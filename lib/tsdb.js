const StorageEngine = require('./storage');
const TTLCleaner = require('./ttl_cleaner');

class TSDB {
  constructor(options = {}) {
    this.dbPath = options.dbPath || './data/tsdb';
    this.ttlInterval = options.ttlInterval || 60000;
    this.enableTTL = options.enableTTL !== false;
    
    this.storage = new StorageEngine(this.dbPath);
    this.ttlCleaner = null;
    this.isOpen = false;
  }

  async open() {
    if (this.isOpen) {
      return;
    }

    await this.storage.open();
    this.isOpen = true;

    if (this.enableTTL) {
      this.ttlCleaner = new TTLCleaner(this.storage, this.ttlInterval);
      this.ttlCleaner.start();
    }
  }

  async close() {
    if (!this.isOpen) {
      return;
    }

    if (this.ttlCleaner) {
      this.ttlCleaner.stop();
      this.ttlCleaner = null;
    }

    await this.storage.close();
    this.isOpen = false;
  }

  async write(metric, value, tags = {}, ttl = null) {
    this._ensureOpen();
    return await this.storage.write(metric, value, tags, ttl);
  }

  async writeWithTimestamp(metric, value, timestamp, tags = {}, ttl = null) {
    this._ensureOpen();
    return await this.storage.writeWithTimestamp(metric, value, timestamp, tags, ttl);
  }

  async query(metric, startTime = 0, endTime = Date.now(), tags = {}) {
    this._ensureOpen();
    return await this.storage.query(metric, startTime, endTime, tags);
  }

  async getMetrics() {
    this._ensureOpen();
    return await this.storage.getAllMetrics();
  }

  async deleteMetric(metric) {
    this._ensureOpen();
    return await this.storage.deleteMetric(metric);
  }

  async getStats() {
    this._ensureOpen();
    return await this.storage.getStats();
  }

  async cleanupExpired() {
    this._ensureOpen();
    return await this.storage.deleteExpiredData();
  }

  async querySQL(sql) {
    this._ensureOpen();
    return await this.storage.querySQL(sql);
  }

  parseSQL(sql) {
    return this.storage.parseSQL(sql);
  }

  onTTLCleanup(event, callback) {
    if (this.ttlCleaner) {
      this.ttlCleaner.on(event, callback);
    }
  }

  _ensureOpen() {
    if (!this.isOpen) {
      throw new Error('Database is not open. Call open() first.');
    }
  }
}

module.exports = TSDB;
