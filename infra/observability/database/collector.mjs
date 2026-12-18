import http from 'node:http'
const engine = process.env.DB_ENGINE
const config = { host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME }
let client
let snapshot = 'db_monitor_up 0\n'
const sections = {}
const status = {}
const value = (name, number, labels = {}) => {
  const n = Number(number)
  if (!Number.isFinite(n)) return ''
  const tags = Object.entries(labels)
    .map(([key, val]) => key + '=' + JSON.stringify(String(val)))
    .join(',')
  return 'db_monitor_' + name + (tags ? '{' + tags + '}' : '') + ' ' + n + '\n'
}
async function section(name, collect) {
  try {
    sections[name] = await collect()
    status[name] = 1
  } catch {
    delete sections[name]
    status[name] = 0
  }
}
async function connect() {
  if (engine === 'postgres') {
    const { Client } = await import('pg')
    client = new Client({ ...config, connectionTimeoutMillis: 5000, query_timeout: 5000, statement_timeout: 5000 })
    client.on('error', () => {})
    await client.connect()
  } else if (engine === 'mysql') {
    const mysql = await import('mysql2/promise')
    client = await mysql.createConnection({ ...config, connectTimeout: 5000, allowPublicKeyRetrieval: true })
    client.on('error', () => {})
  } else {
    const { MongoClient } = await import('mongodb')
    const auth = config.user ? encodeURIComponent(config.user) + ':' + encodeURIComponent(config.password) + '@' : ''
    client = new MongoClient('mongodb://' + auth + config.host + ':27017/?directConnection=true&authSource=admin', {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 5000,
      maxPoolSize: 1,
    })
    await client.connect()
  }
}
async function postgres() {
  await client.query('SELECT 1')
  await section('sessions', async () => {
    const {
      rows: [r],
    } = await client.query(
      "SELECT count(*) AS connections, count(*) FILTER (WHERE state='active' AND pid <> pg_backend_pid()) AS active, count(*) FILTER (WHERE state='active' AND pid <> pg_backend_pid() AND query_start < now() - interval '1 second') AS slow, count(*) FILTER (WHERE wait_event_type='Lock') AS locks FROM pg_stat_activity WHERE datname=current_database()",
    )
    return value('connections', r.connections) + value('active_connections', r.active) + value('slow_active', r.slow) + value('lock_waits', r.locks)
  })
  await section('database', async () => {
    const {
      rows: [r],
    } = await client.query(
      'SELECT xact_commit, xact_rollback, blks_hit, blks_read, deadlocks, pg_database_size(datname) AS size FROM pg_stat_database WHERE datname=current_database()',
    )
    return (
      value('transactions_total', r.xact_commit, { kind: 'commit' }) +
      value('transactions_total', r.xact_rollback, { kind: 'rollback' }) +
      value('cache_hits_total', r.blks_hit) +
      value('disk_reads_total', r.blks_read) +
      value('deadlocks_total', r.deadlocks) +
      value('size_bytes', r.size)
    )
  })
  await section('vacuum', async () => {
    const {
      rows: [r],
    } = await client.query('SELECT coalesce(sum(n_dead_tup),0) AS dead FROM pg_stat_user_tables')
    return value('dead_tuples', r.dead)
  })
  await section('statements', async () => {
    const {
      rows: [r],
    } = await client.query(
      'SELECT coalesce(sum(calls),0) AS calls, coalesce(sum(total_exec_time),0)/1000 AS seconds FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database())',
    )
    return value('queries_total', r.calls) + value('query_seconds_total', r.seconds)
  })
}
async function mysql() {
  await client.ping()
  await section('status', async () => {
    const [rows] = await client.query('SHOW GLOBAL STATUS')
    const s = Object.fromEntries(rows.map((r) => [r.Variable_name, r.Value]))
    const fields = {
      connections: 'Threads_connected',
      active_connections: 'Threads_running',
      queries_total: 'Questions',
      slow_queries_total: 'Slow_queries',
      lock_wait_milliseconds_total: 'Innodb_row_lock_time',
      disk_reads_total: 'Innodb_buffer_pool_reads',
      cache_requests_total: 'Innodb_buffer_pool_read_requests',
      disk_temp_tables_total: 'Created_tmp_disk_tables',
    }
    return Object.entries(fields)
      .map(([m, k]) => value(m, s[k]))
      .join('')
  })
  await section('sessions', async () => {
    const [rows] = await client.query(
      "SELECT count(*) AS slow FROM information_schema.PROCESSLIST WHERE COMMAND <> 'Sleep' AND TIME > 1 AND ID <> CONNECTION_ID()",
    )
    const [limits] = await client.query('SELECT @@max_connections AS maximum')
    return value('slow_active', rows[0].slow) + value('connection_limit', limits[0].maximum)
  })
  await section('database', async () => {
    const [rows] = await client.execute(
      'SELECT coalesce(sum(DATA_LENGTH + INDEX_LENGTH),0) AS size FROM information_schema.TABLES WHERE TABLE_SCHEMA=?',
      [config.database],
    )
    return value('size_bytes', rows[0].size)
  })
  await section('statements', async () => {
    const [rows] = await client.execute(
      'SELECT coalesce(sum(COUNT_STAR),0) AS calls, coalesce(sum(SUM_TIMER_WAIT),0)/1000000000000 AS seconds FROM performance_schema.events_statements_summary_by_digest WHERE SCHEMA_NAME=?',
      [config.database],
    )
    return value('latency_operations_total', rows[0].calls) + value('query_seconds_total', rows[0].seconds)
  })
}
async function mongo() {
  const admin = client.db('admin')
  await admin.command({ ping: 1 })
  await section('status', async () => {
    const s = await admin.command({ serverStatus: 1 })
    let out =
      value('connections', s.connections.current) +
      value('available_connections', s.connections.available) +
      value('active_connections', s.connections.active)
    for (const [kind, n] of Object.entries(s.opcounters ?? {})) out += value('queries_total', n, { kind })
    for (const [kind, n] of Object.entries(s.opLatencies ?? {}))
      out += value('query_seconds_total', Number(n.latency) / 1e6, { kind }) + value('latency_operations_total', n.ops, { kind })
    for (const kind of ['readers', 'writers']) out += value('lock_waits', s.globalLock?.currentQueue?.[kind], { kind })
    out += value('cache_bytes', s.wiredTiger?.cache?.['bytes currently in the cache'], { kind: 'used' })
    out += value('cache_bytes', s.wiredTiger?.cache?.['maximum bytes configured'], { kind: 'max' })
    return out + value('documents_scanned_total', s.metrics?.queryExecutor?.scannedObjects)
  })
  await section('sessions', async () => {
    const s = await admin.command({
      currentOp: 1,
      active: true,
      secs_running: { $gt: 1 },
      'command.hello': { $exists: false },
      'command.isMaster': { $exists: false },
      'command.ismaster': { $exists: false },
    })
    return value('slow_active', s.inprog.length)
  })
  await section('database', async () => {
    const s = await client.db(config.database).command({ dbStats: 1 })
    return value('size_bytes', s.storageSize + s.indexSize)
  })
}
async function poll() {
  try {
    if (!client) await connect()
    await { postgres, mysql, mongo }[engine]()
    snapshot =
      value('up', 1) +
      Object.values(sections).join('') +
      Object.entries(status)
        .map(([section, up]) => value('collection_up', up, { section }))
        .join('')
  } catch {
    snapshot = value('up', 0)
    try {
      if (engine === 'mongo') await client?.close()
      else await client?.end()
    } catch {}
    client = undefined
  }
  setTimeout(poll, 15000).unref()
}
http
  .createServer((req, res) => {
    if (req.url !== '/metrics') {
      res.writeHead(404)
      res.end()
      return
    }
    res.setHeader('Content-Type', 'text/plain; version=0.0.4')
    res.end(snapshot)
  })
  .listen(9400, '0.0.0.0')
poll()
