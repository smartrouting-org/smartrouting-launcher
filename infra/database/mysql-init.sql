-- La base y el usuario se crean mediante las variables de entorno del contenedor.

CREATE DATABASE IF NOT EXISTS customersdb;
GRANT ALL PRIVILEGES ON customersdb.* TO 'payments_user'@'%';

CREATE TABLE IF NOT EXISTS customersdb.customers (
  id VARCHAR(191) NOT NULL,
  name VARCHAR(191) NOT NULL,
  email VARCHAR(191) NOT NULL,
  document VARCHAR(191) NOT NULL,
  status ENUM('PENDING', 'ACTIVE', 'SUSPENDED', 'INACTIVE') NOT NULL DEFAULT 'PENDING',
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updatedAt DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY customers_email_key (email),
  UNIQUE KEY customers_document_key (document),
  KEY customers_status_idx (status),
  KEY customers_createdAt_idx (createdAt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS customersdb.customer_addresses (
  id VARCHAR(191) NOT NULL,
  customerId VARCHAR(191) NOT NULL,
  street VARCHAR(191) NOT NULL,
  city VARCHAR(191) NOT NULL,
  state VARCHAR(191) NOT NULL,
  country VARCHAR(191) NOT NULL,
  postalCode VARCHAR(191) NOT NULL,
  isPrimary BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (id),
  KEY customer_addresses_customerId_idx (customerId),
  CONSTRAINT customer_addresses_customerId_fkey FOREIGN KEY (customerId) REFERENCES customersdb.customers(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;
