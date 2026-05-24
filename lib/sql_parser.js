class SQLParser {
  constructor() {
    this.aggregators = ['avg', 'sum', 'min', 'max', 'count', 'first', 'last'];
  }

  parse(sql) {
    const result = {
      select: [],
      metric: null,
      startTime: null,
      endTime: null,
      tags: {},
      groupBy: {
        time: null,
        tags: []
      }
    };

    let remaining = sql.trim();

    const selectMatch = remaining.match(/^SELECT\s+(.+?)\s+FROM\s+/i);
    if (!selectMatch) {
      throw new Error('Invalid SQL: must have SELECT ... FROM');
    }
    
    const selectClause = selectMatch[1];
    remaining = remaining.substring(selectMatch[0].length);
    
    this.parseSelectClause(selectClause, result);

    const metricMatch = remaining.match(/^([^\s]+)/);
    if (!metricMatch) {
      throw new Error('Invalid SQL: missing metric name');
    }
    result.metric = metricMatch[1];
    remaining = remaining.substring(metricMatch[0].length).trim();

    const whereMatch = remaining.match(/^WHERE\s+(.+?)(?=\s+GROUP\s+BY\s+|$)/i);
    if (whereMatch) {
      this.parseWhereClause(whereMatch[1], result);
      remaining = remaining.substring(whereMatch[0].length).trim();
    }

    const groupByMatch = remaining.match(/^GROUP\s+BY\s+(.+)$/i);
    if (groupByMatch) {
      this.parseGroupByClause(groupByMatch[1], result);
    }

    this.validate(result);
    return result;
  }

  parseSelectClause(clause, result) {
    const items = clause.split(',').map(s => s.trim());
    
    for (const item of items) {
      const aggMatch = item.match(/^(avg|sum|min|max|count|first|last)\s*\(\s*(\w+)\s*\)$/i);
      if (aggMatch) {
        result.select.push({
          type: 'aggregator',
          function: aggMatch[1].toLowerCase(),
          field: aggMatch[2]
        });
      } else if (item === '*') {
        result.select.push({ type: 'wildcard' });
      } else {
        result.select.push({
          type: 'field',
          name: item
        });
      }
    }
  }

  parseWhereClause(clause, result) {
    const conditions = clause.split(/\s+AND\s+/i);
    
    for (const cond of conditions) {
      const timeMatch = cond.match(/^time\s*(>=|<=|>|<|=)\s*['"]?([^'"]+)['"]?$/i);
      if (timeMatch) {
        const op = timeMatch[1];
        const value = this.parseTimeValue(timeMatch[2]);
        
        if (op === '>=' || op === '>') {
          result.startTime = value;
        } else if (op === '<=' || op === '<') {
          result.endTime = value;
        }
        continue;
      }

      const tagMatch = cond.match(/^(\w+)\s*=\s*['"]?([^'"]+)['"]?$/);
      if (tagMatch) {
        result.tags[tagMatch[1]] = tagMatch[2];
      }
    }
  }

  parseGroupByClause(clause, result) {
    const items = clause.split(',').map(s => s.trim());
    
    for (const item of items) {
      const timeMatch = item.match(/^time\s*\(\s*(\d+)(s|m|h|d|w)\s*\)$/i);
      if (timeMatch) {
        const value = parseInt(timeMatch[1], 10);
        const unit = timeMatch[2].toLowerCase();
        result.groupBy.time = this.timeToMs(value, unit);
        continue;
      }

      result.groupBy.tags.push(item);
    }
  }

  parseTimeValue(value) {
    if (/^\d+$/.test(value)) {
      return parseInt(value, 10);
    }
    
    const parsed = Date.parse(value);
    if (!isNaN(parsed)) {
      return parsed;
    }
    
    throw new Error(`Invalid time value: ${value}`);
  }

  timeToMs(value, unit) {
    const multipliers = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
      w: 7 * 24 * 60 * 60 * 1000
    };
    return value * (multipliers[unit] || 1000);
  }

  validate(result) {
    if (!result.metric) {
      throw new Error('Metric name is required');
    }

    const hasAggregator = result.select.some(s => s.type === 'aggregator');
    if (result.groupBy.time && !hasAggregator) {
      throw new Error('GROUP BY time requires an aggregate function in SELECT');
    }
  }
}

module.exports = SQLParser;
