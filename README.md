# TSDB CLI - 时序数据库命令行工具

一个简单的时序数据库 CLI 工具，基于 LevelDB 存储引擎，使用 Protobuf 进行数据序列化，并支持 TTL（生存时间）机制。

## 功能特性

- **LevelDB 存储引擎**: 高性能、轻量级的键值存储
- **Protobuf 序列化**: 高效的数据序列化格式
- **TTL 机制**: 支持数据自动过期，后台线程定期清理
- **标签支持**: 支持多标签索引和过滤
- **命令行工具**: 丰富的 CLI 命令，方便操作

## 安装

```bash
npm install
```

## 使用方法

### 全局链接（可选）

```bash
npm link
```

之后可以直接使用 `tsdb` 命令。

### 写入数据

```bash
# 写入一个数据点
node bin/tsdb.js write cpu_usage 75.5

# 带标签写入
node bin/tsdb.js write cpu_usage 75.5 --tags host=server1,region=us-east

# 带 TTL 写入（3600秒后过期）
node bin/tsdb.js write cpu_usage 75.5 --tags host=server1 --ttl 3600

# 指定时间戳写入
node bin/tsdb.js write cpu_usage 75.5 --timestamp 1704067200000
```

### 查询数据

```bash
# 查询所有数据
node bin/tsdb.js query cpu_usage

# 按时间范围查询
node bin/tsdb.js query cpu_usage --start 2024-01-01 --end 2024-01-02

# 按标签过滤
node bin/tsdb.js query cpu_usage --tags host=server1

# JSON 格式输出
node bin/tsdb.js query cpu_usage --format json

# CSV 格式输出
node bin/tsdb.js query cpu_usage --format csv
```

### 列出所有指标

```bash
node bin/tsdb.js list
```

### 查看统计信息

```bash
node bin/tsdb.js stats
```

### 手动清理过期数据

```bash
node bin/tsdb.js cleanup
```

### 删除指标

```bash
node bin/tsdb.js delete cpu_usage
```

### SQL 降采样查询

```bash
# 按小时计算平均值
node bin/tsdb.js sql "SELECT avg(value) FROM cpu_usage GROUP BY time(1h)"

# 多聚合函数查询
node bin/tsdb.js sql "SELECT avg(value), max(value), min(value), count(value) FROM cpu_usage GROUP BY time(30m)"

# 带标签过滤
node bin/tsdb.js sql "SELECT sum(value) FROM cpu_usage WHERE host=server1 GROUP BY time(1d)"

# JSON 格式输出
node bin/tsdb.js sql "SELECT avg(value) FROM cpu_usage GROUP BY time(1h)" --format json
```

支持的聚合函数: `avg`, `sum`, `min`, `max`, `count`, `first`, `last`

支持的时间单位: `s` (秒), `m` (分钟), `h` (小时), `d` (天), `w` (周)

## 项目结构

```
.
├── bin/
│   └── tsdb.js          # CLI 入口文件
├── cli/
│   └── index.js         # CLI 命令实现
├── lib/
│   ├── storage.js       # LevelDB 存储引擎封装
│   ├── ttl_cleaner.js   # TTL 后台清理机制
│   └── tsdb.js          # TSDB 主类
├── proto/
│   └── timeseries.proto # Protobuf 数据结构定义
├── test.js              # 测试脚本
├── package.json
└── README.md
```

## API 使用

### 基本使用

```javascript
const TSDB = require('./lib/tsdb');

async function main() {
  const db = new TSDB({
    dbPath: './data/tsdb',
    ttlInterval: 60000,  // TTL 清理间隔（毫秒）
    enableTTL: true      // 启用 TTL 后台清理
  });

  await db.open();

  // 写入数据
  await db.write('cpu_usage', 75.5, { host: 'server1' }, 3600);

  // 查询数据
  const data = await db.query('cpu_usage', startTime, endTime, { host: 'server1' });
  
  // 获取统计
  const stats = await db.getStats();

  await db.close();
}

main();
```

### TTL 事件监听

```javascript
db.onTTLCleanup('cleanup:start', () => {
  console.log('Starting TTL cleanup...');
});

db.onTTLCleanup('cleanup:deleted', (count) => {
  console.log(`Deleted ${count} expired points`);
});

db.onTTLCleanup('cleanup:complete', (count) => {
  console.log(`Cleanup complete, deleted ${count} points`);
});

db.onTTLCleanup('cleanup:error', (error) => {
  console.error('Cleanup error:', error);
});
```

## 数据格式

### Protobuf 定义

```protobuf
message DataPoint {
  int64 timestamp = 1;    // 时间戳（毫秒）
  double value = 2;       // 数值
  string metric = 3;      // 指标名称
  map<string, string> tags = 4;  // 标签
  int64 ttl = 5;          // TTL（秒）
  int64 expire_at = 6;    // 过期时间戳（毫秒）
}
```

### 存储键格式

- 数据键: `ts:<metric>:<timestamp>:<tags>`
- TTL 索引键: `ttl:<expire_at>:<metric>:<timestamp>:<tags>`

## 运行测试

```bash
# 基本功能测试
npm test

# 并发安全测试
node test_concurrent.js

# 降采样查询测试
node test_downsampling.js
```

## 技术栈

- **LevelDB**: 嵌入式键值存储
- **Protocol Buffers**: 数据序列化
- **Node.js**: 运行时环境
- **yargs**: CLI 框架
- **chalk**: 终端颜色输出

## License

ISC
