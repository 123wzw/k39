const Aggregator = require('./aggregator');

class TimeWindowProcessor {
  constructor() {
    this.aggregator = new Aggregator();
  }

  alignToWindow(timestamp, windowSize) {
    return Math.floor(timestamp / windowSize) * windowSize;
  }

  processStreaming(points, parsedQuery) {
    const windowSize = parsedQuery.groupBy.time;
    if (!windowSize) {
      return [{
        time: null,
        ...this.aggregator.aggregate(points, parsedQuery.select)
      }];
    }

    const windows = new Map();
    const tagGroups = parsedQuery.groupBy.tags;

    for (const point of points) {
      const windowStart = this.alignToWindow(parseInt(point.timestamp, 10), windowSize);
      let windowKey = String(windowStart);
      
      if (tagGroups.length > 0) {
        const tagValues = tagGroups.map(t => point.tags?.[t] || '').join('|');
        windowKey = `${windowStart}|${tagValues}`;
      }

      if (!windows.has(windowKey)) {
        const window = {
          time: windowStart,
          _accumulators: {}
        };
        
        for (const clause of parsedQuery.select) {
          if (clause.type === 'aggregator') {
            window._accumulators[`${clause.function}(${clause.field})`] = 
              this.aggregator.createAccumulator(clause.function);
          }
        }
        
        if (tagGroups.length > 0) {
          tagGroups.forEach(t => {
            window[t] = point.tags?.[t] || '';
          });
        }
        
        windows.set(windowKey, window);
      }

      const window = windows.get(windowKey);
      for (const clause of parsedQuery.select) {
        if (clause.type === 'aggregator') {
          const key = `${clause.function}(${clause.field})`;
          const value = point[clause.field];
          if (typeof value === 'number') {
            this.aggregator.accumulate(window._accumulators[key], clause.function, value);
          }
        }
      }
    }

    const results = Array.from(windows.values()).map(window => {
      const result = { time: window.time };
      
      for (const clause of parsedQuery.select) {
        if (clause.type === 'aggregator') {
          const key = `${clause.function}(${clause.field})`;
          result[key] = this.aggregator.finalize(window._accumulators[key], clause.function);
        }
      }
      
      for (const tag of parsedQuery.groupBy.tags) {
        result[tag] = window[tag];
      }
      
      return result;
    });

    return results.sort((a, b) => a.time - b.time);
  }

  process(points, parsedQuery) {
    const windowSize = parsedQuery.groupBy.time;
    if (!windowSize) {
      return [{
        time: null,
        ...this.aggregator.aggregate(points, parsedQuery.select)
      }];
    }

    const sortedPoints = [...points].sort((a, b) => a.timestamp - b.timestamp);
    return this.processStreaming(sortedPoints, parsedQuery);
  }
}

module.exports = TimeWindowProcessor;
