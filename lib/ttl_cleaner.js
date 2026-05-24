const EventEmitter = require('events');

class TTLCleaner extends EventEmitter {
  constructor(storage, intervalMs = 60000) {
    super();
    this.storage = storage;
    this.intervalMs = intervalMs;
    this.intervalId = null;
    this.isRunning = false;
  }

  start() {
    if (this.intervalId) {
      return;
    }

    this.isRunning = true;
    this.emit('start');

    this.intervalId = setInterval(async () => {
      await this._cleanup();
    }, this.intervalMs);

    setTimeout(() => this._cleanup(), 1000);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      this.isRunning = false;
      this.emit('stop');
    }
  }

  async _cleanup() {
    if (!this.isRunning) {
      return;
    }

    try {
      this.emit('cleanup:start');
      
      const deletedCount = await this.storage.deleteExpiredData();
      
      if (deletedCount > 0) {
        this.emit('cleanup:deleted', deletedCount);
      }
      
      this.emit('cleanup:complete', deletedCount);
    } catch (error) {
      this.emit('cleanup:error', error);
    }
  }

  async runManualCleanup() {
    return await this._cleanup();
  }

  isActive() {
    return this.isRunning;
  }
}

module.exports = TTLCleaner;
