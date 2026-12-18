const { join } = require('path')
const { merge } = require('webpack-merge')
// eslint-disable-next-line @nx/enforce-module-boundaries
const commonConfig = require('../../webpack.lib.config')

module.exports = merge(commonConfig, {
  output: {
    path: join(__dirname, '../../dist/libs/resilience'),
  },
})
