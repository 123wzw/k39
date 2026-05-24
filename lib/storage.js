const { Level } = require('level');
const protobuf = require('protobufjs');
const path = require('path');
const RWLock = require('./rwlock');
const SQLParser = require('./sql_parser');
const TimeWindowProcessor = require('./time_window');

class StorageEngine {
  constructor(dbPath = './data/tsdb') {
    this.dbPath = dbPath;
    this.db = null;
    this.DataPoint = null;
    this.DataPointList = null;
    this.lock = new RWLock();
    this.isClosed = false;
    this.sqlParser = new SQLParser();
    this.timeWindowProcessor = new TimeWindowProcessor();
  }

  async open() {
    return await this.lock.withWrite(async () => {
      this.db = new Level(this.dbPath, { 
        valueEncoding: 'binary',
        createIfMissing: true,
        errorIfExists: false
      });
      await this.db.open();
      this.isClosed = false;
      
      const root = await protobuf.load(path.join(__dirname, '..', 'proto', 'timeseries.proto'));
      this.DataPoint = root.lookupType('timeseries.DataPoint');
      this.DataPointList = root.lookupType('timeseries.DataPointList');
    });
  }

  async close() {
    return await this.lock.withWrite(async () => {
      if (this.db) {
        this.isClosed = true;
        await this.db.close();
        this.db = null;
      }
    });
  }

  _checkClosed() {
    if (this.isClosed || !this.db) {
      throw new Error('Database is closed');
    }
  }

  _serializeDataPoint(point) {
    const message = this.DataPoint.create(point);
    return this.DataPoint.encode(message).finish();
  }

  _deserializeDataPoint(buffer) {
    const message = this.DataPoint.decode(buffer);
    return this.DataPoint.toObject(message, { longs: String });
  }

  _getKey(metric, timestamp, tags = {}) {
    const tagStr = Object.entries(tags)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
    return `ts:${metric}:${timestamp}:${tagStr}`;
  }

  _getTTLIndexKey(expireAt, metric, timestamp, tags = {}) {
    const tagStr = Object.entries(tags)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
    return `ttl:${expireAt}:${metric}:${timestamp}:${tagStr}`;
  }

  async write(metric, value, tags = {}, ttl = null) {
    return await this.lock.withWrite(async () => {
      this._checkClosed();
      
      const timestamp = Date.now();
      const expireAt = ttl ? timestamp + ttl * 1000 : null;
      
      const point = {
        timestamp,
        value,
        metric,
        tags,
        ttl: ttl || 0,
        expireAt: expireAt || 0
      };

      const key = this._getKey(metric, timestamp, tags);
      const valueBuffer = this._serializeDataPoint(point);
      
      const batch = this.db.batch();
      batch.put(key, valueBuffer);
      
      if (expireAt) {
        const ttlKey = this._getTTLIndexKey(expireAt, metric, timestamp, tags);
        batch.put(ttlKey, key);
      }
      
      await batch.write();
      return point;
    });
  }

  async writeWithTimestamp(metric, value, timestamp, tags = {}, ttl = null) {
    return await this.lock.withWrite(async () => {
      this._checkClosed();
      
      const expireAt = ttl ? timestamp + ttl * 1000 : null;
      
      const point = {
        timestamp,
        value,
        metric,
        tags,
        ttl: ttl || 0,
        expireAt: expireAt || 0
      };

      const key = this._getKey(metric, timestamp, tags);
      const valueBuffer = this._serializeDataPoint(point);
      
      const batch = this.db.batch();
      batch.put(key, valueBuffer);
      
      if (expireAt) {
        const ttlKey = this._getTTLIndexKey(expireAt, metric, timestamp, tags);
        batch.put(ttlKey, key);
      }
      
      await batch.write();
      return point;
    });
  }

  async _safeIterate(iteratorOptions, processor) {
    let iterator = null;
    try {
      iterator = this.db.iterator(iteratorOptions);
      for await (const item of iterator) {
        await processor(item);
      }
    } finally {
      if (iterator) {
        try {
          await iterator.close();
        } catch (e) {
        }
      }
    }
  }

  async query(metric, startTime = 0, endTime = Date.now(), tags = {}) {
    return await this.lock.withRead(async () => {
      this._checkClosed();
      
      const results = [];
      const prefix = `ts:${metric}:`;
      
      await this._safeIterate({
        gte: prefix,
        lte: prefix + '\xff',
        keys: true,
        values: true
      }, async ([key, value]) => {
        try {
          const point = this._deserializeDataPoint(value);
          
          if (point.timestamp >= startTime && point.timestamp <= endTime) {
            const tagMatch = Object.entries(tags).every(
              ([k, v]) => point.tags[k] === v
            );
            if (tagMatch) {
              results.push(point);
            }
          }
        } catch (e) {
        }
      });
      
      return results.sort((a, b) => a.timestamp - b.timestamp);
    });
  }

  async deleteExpiredData(currentTime = Date.now()) {
    return await this.lock.withWrite(async () => {
      this._checkClosed();
      
      const keysToDelete = [];
      
      await this._safeIterate({
        gte: 'ttl:',
        lte: 'ttl:' + '\xff',
        keys: true,
        values: true
      }, async ([ttlKey, dataKey]) => {
        try {
          const expireAt = parseInt(ttlKey.split(':')[1], 10);
          
          if (expireAt <= currentTime) {
            keysToDelete.push({ ttlKey, dataKey });
          }
        } catch (e) {
        }
      });
      
      if (keysToDelete.length > 0) {
        const batch = this.db.batch();
        for (const { ttlKey, dataKey } of keysToDelete) {
          batch.del(ttlKey);
          batch.del(dataKey);
        }
        await batch.write();
      }
      
      return keysToDelete.length;
    });
  }

  async getAllMetrics() {
    return await this.lock.withRead(async () => {
      this._checkClosed();
      
      const metrics = new Set();
      
      await this._safeIterate({
        gte: 'ts:',
        lte: 'ts:' + '\xff',
        keys: true,
        values: false
      }, async ([key]) => {
        try {
          const parts = key.split(':');
          if (parts.length >= 2) {
            metrics.add(parts[1]);
          }
        } catch (e) {
        }
      });
      
      return Array.from(metrics);
    });
  }

  async deleteMetric(metric) {
    return await this.lock.withWrite(async () => {
      this._checkClosed();
      
      const keysToDelete = [];
      
      await this._safeIterate({
        gte: `ts:${metric}:`,
        lte: `ts:${metric}:\xff`,
        keys: true,
        values: false
      }, async ([key]) => {
        keysToDelete.push(key);
      });
      
      await this._safeIterate({
        gte: `ttl:`,
        lte: `ttl:\xff`,
        keys: true,
        values: false
      }, async ([key]) => {
        if (key.includes(`:${metric}:`)) {
          keysToDelete.push(key);
        }
      });
      
      if (keysToDelete.length > 0) {
        const batch = this.db.batch();
        for (const key of keysToDelete) {
          batch.del(key);
        }
        await batch.write();
      }
      
      return keysToDelete.length;
    });
  }

  async getStats() {
    return await this.lock.withRead(async () => {
      this._checkClosed();
      
      let totalPoints = 0;
      let ttlPoints = 0;
      
      await this._safeIterate({
        gte: 'ts:',
        lte: 'ts:' + '\xff',
        keys: true,
        values: false
      }, async () => {
        totalPoints++;
      });
      
      await this._safeIterate({
        gte: 'ttl:',
        lte: 'ttl:' + '\xff',
        keys: true,
        values: false
      }, async () => {
        ttlPoints++;
      });
      
      return {
        totalPoints,
        ttlPoints
      };
    });
  }

  async compact() {
    return await this.lock.withWrite(async () => {
      this._checkClosed();
      
      if (typeof this.db.compactRange === 'function') {
        await this.db.compactRange('', '\xff');
      }
    });
  }

  async querySQL(sql) {
    return await this.lock.withRead(async () => {
      this._checkClosed();
      
      const parsed = this.sqlParser.parse(sql);
      const results = [];
      const prefix = `ts:${parsed.metric}:`;
      
      const startTime = parsed.startTime || 0;
      const endTime = parsed.endTime || Date.now();
      
      await this._safeIterate({
        gte: prefix,
        lte: prefix + '\xff',
        keys: true,
        values: true
      }, async ([key, value]) => {
        try {
          const point = this._deserializeDataPoint(value);
          const pointTime = parseInt(point.timestamp, 10);
          
          if (pointTime >= startTime && pointTime <= endTime) {
            const tagMatch = Object.entries(parsed.tags).every(
              ([k, v]) => point.tags[k] === v
            );
            if (tagMatch) {
              results.push(point);
            }
          }
        } catch (e) {
        }
      });
      
      return this.timeWindowProcessor.process(results, parsed);
    });
  }

  parseSQL(sql) {
    return this.sqlParser.parse(sql);
  }
}

module.exports = StorageEngine;
