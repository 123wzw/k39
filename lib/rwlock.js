class RWLock {
  constructor() {
    this.readers = 0;
    this.writer = false;
    this.queue = [];
  }

  async acquireRead() {
    return new Promise((resolve) => {
      if (!this.writer && this.queue.length === 0) {
        this.readers++;
        resolve();
      } else {
        this.queue.push({ type: 'read', resolve });
      }
    });
  }

  async acquireWrite() {
    return new Promise((resolve) => {
      if (!this.writer && this.readers === 0 && this.queue.length === 0) {
        this.writer = true;
        resolve();
      } else {
        this.queue.push({ type: 'write', resolve });
      }
    });
  }

  releaseRead() {
    this.readers--;
    this._processQueue();
  }

  releaseWrite() {
    this.writer = false;
    this._processQueue();
  }

  _processQueue() {
    if (this.queue.length === 0) return;

    const next = this.queue[0];

    if (next.type === 'read') {
      if (!this.writer) {
        this.queue.shift();
        this.readers++;
        next.resolve();
        this._processQueue();
      }
    } else if (next.type === 'write') {
      if (!this.writer && this.readers === 0) {
        this.queue.shift();
        this.writer = true;
        next.resolve();
      }
    }
  }

  async withRead(fn) {
    await this.acquireRead();
    try {
      return await fn();
    } finally {
      this.releaseRead();
    }
  }

  async withWrite(fn) {
    await this.acquireWrite();
    try {
      return await fn();
    } finally {
      this.releaseWrite();
    }
  }
}

module.exports = RWLock;
