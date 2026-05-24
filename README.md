# 企业官网 — Cloudflare Worker 全栈方案

基于 Cloudflare Worker + KV + R2 构建的现代化企业官方网站。包含前台品牌展示和完整后台管理系统，零服务器成本，全球CDN加速。

---

## 功能清单

### 前台展示

- Hero 首屏横幅（动态渐变背景 + 品牌标语）
- 关于我们（公司简介 + 统计数据）
- 服务展示（6大核心服务卡片 + 悬浮动效）
- 新闻动态（文章列表 + 分类筛选 + 详情页）
- 互动投票（实时百分比 + 防重复投票）
- 联系我们（公司信息 + 在线留言表单）
- 页脚（快速链接 + 服务导航 + 联系方式）

### 后台管理（访问 /admin）

- 仪表盘（数据总览 + 快速操作）
- 文章管理（Quill 富文本编辑器，支持标题/加粗/链接/图片/代码块/引用/颜色）
- 服务管理（增删改服务项目，20+可选图标）
- 投票管理（创建投票，动态添加选项，查看票数）
- 留言管理（查看删除客户留言）
- 网站设置（标题/Logo/Favicon/Hero文案/公司简介/联系方式/修改密码）
- 图片上传（上传至R2存储，CDN全球加速访问）

---

## 技术架构


### 技术栈

| 组件 | 技术 | 说明 |
|------|------|------|
| 运行环境 | Cloudflare Worker | 边缘计算，全球300+节点 |
| 数据存储 | Cloudflare KV | 键值数据库，毫秒级读取 |
| 文件存储 | Cloudflare R2 | 对象存储，零出口费用 |
| 前端样式 | 纯CSS | 无框架依赖 |
| 字体 | Google Fonts | Syne + Lora + DM Mono |
| 图标 | Font Awesome 6.5 | 矢量图标 |
| 富文本 | Quill.js 1.3.7 | 所见即所得编辑器 |

### KV 数据结构

| Key | 说明 |
|-----|------|
| cfg | 全站配置（标题/Logo/联系方式/密码哈希） |
| sess:{sid} | 登录会话，TTL 24小时 |
| art:list / art:{id} | 文章列表和单篇文章 |
| svc:list / svc:{id} | 服务列表和单个服务 |
| poll:list / poll:{id} | 投票列表和单个投票 |
| msg:list / msg:{id} | 留言列表和单条留言 |

### 绑定变量

| binding | 类型 | 代码访问 | 用途 |
|---------|------|---------|------|
| KV | KV Namespace | env.KV | 存储所有数据 |
| R2 | R2 Bucket | env.R2 | 存储上传图片 |

---

## 部署指南

### 前提条件

- Node.js v16+
- Wrangler CLI（npm install -g wrangler）
- Cloudflare 账户

### 部署步骤

**1. 登录 Cloudflare**

**2. 创建项目**

**3. 创建 KV 命名空间**

**5. 创建 wrangler.toml**
```toml
name = "corporate-site"
main = "src/index.js"
compatibility_date = "2024-09-23"

[[kv_namespaces]]
binding = "KV"
id = "替换为你的KV_ID"

[[r2_buckets]]
binding = "R2"
bucket_name = "corporate-uploads"
npx wrangler deploy
corporate-site/
├── wrangler.toml     # Worker 部署配置（绑定KV和R2）
├── package.json      # Node.js 项目配置
├── README.md         # 本文档
└── src/
    └── index.js      # Worker 主代码
                        ├── 路由系统
                        ├── 认证模块（登录/会话/密码）
                        ├── 前台页面（首页/文章列表/详情）
                        ├── 后台管理（仪表盘/文章/服务/投票/设置）
                        ├── API（投票/留言/图片上传）
                        └── CSS样式（前台+后台）
常见问题

Q: 部署报 fetch failed
A: 需要设置代理，参考上方网络代理配置。


Q: 忘记后台密码
A: 在 Cloudflare Dashboard 的 KV 中删除 cfg 键，重置为默认密码 admin。


Q: 图片上传失败
A: 检查 wrangler.toml 中 R2 的 bucket_name 是否正确，桶是否已创建。
