class Aggregator {
  constructor() {
    this.functions = {
      avg: this.avg.bind(this),
      sum: this.sum.bind(this),
      min: this.min.bind(this),
      max: this.max.bind(this),
      count: this.count.bind(this),
      first: this.first.bind(this),
      last: this.last.bind(this)
    };
  }

  createAccumulator(funcName) {
    switch (funcName) {
      case 'avg':
        return { sum: 0, count: 0 };
      case 'sum':
        return { value: 0 };
      case 'min':
        return { value: Infinity };
      case 'max':
        return { value: -Infinity };
      case 'count':
        return { value: 0 };
      case 'first':
        return { value: null, found: false };
      case 'last':
        return { value: null };
      default:
        throw new Error(`Unknown aggregator: ${funcName}`);
    }
  }

  accumulate(acc, funcName, value) {
    switch (funcName) {
      case 'avg':
        acc.sum += value;
        acc.count++;
        break;
      case 'sum':
        acc.value += value;
        break;
      case 'min':
        if (value < acc.value) acc.value = value;
        break;
      case 'max':
        if (value > acc.value) acc.value = value;
        break;
      case 'count':
        acc.value++;
        break;
      case 'first':
        if (!acc.found) {
          acc.value = value;
          acc.found = true;
        }
        break;
      case 'last':
        acc.value = value;
        break;
    }
  }

  finalize(acc, funcName) {
    switch (funcName) {
      case 'avg':
        return acc.count > 0 ? acc.sum / acc.count : 0;
      case 'sum':
      case 'min':
      case 'max':
      case 'count':
      case 'first':
      case 'last':
        return acc.value;
      default:
        return null;
    }
  }

  avg(points, field) {
    if (points.length === 0) return 0;
    const sum = points.reduce((s, p) => s + p[field], 0);
    return sum / points.length;
  }

  sum(points, field) {
    return points.reduce((s, p) => s + p[field], 0);
  }

  min(points, field) {
    if (points.length === 0) return null;
    return Math.min(...points.map(p => p[field]));
  }

  max(points, field) {
    if (points.length === 0) return null;
    return Math.max(...points.map(p => p[field]));
  }

  count(points) {
    return points.length;
  }

  first(points, field) {
    return points.length > 0 ? points[0][field] : null;
  }

  last(points, field) {
    return points.length > 0 ? points[points.length - 1][field] : null;
  }

  aggregate(points, selectClauses) {
    if (points.length === 0) {
      return {};
    }

    const result = {};
    
    for (const clause of selectClauses) {
      if (clause.type === 'aggregator') {
        const func = this.functions[clause.function];
        const key = `${clause.function}(${clause.field})`;
        result[key] = func(points, clause.field);
      } else if (clause.type === 'field') {
        result[clause.name] = points[0]?.[clause.name];
      }
    }
    
    return result;
  }
}

module.exports = Aggregator;
