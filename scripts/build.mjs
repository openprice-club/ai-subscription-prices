/**
 * 从 OpenPrice（https://openprice.club）的开放数据接口拉每天的快照，生成本仓库的 README.md、data/ 和 docs/（GitHub Pages 网页）。
 * GitHub Actions 每天跑一次（.github/workflows/sync.yml）；本地也能跑：node scripts/build.mjs
 * 只用 Node 自带的 fetch，不装依赖。
 */
import { mkdir, writeFile } from 'node:fs/promises';

const SITE = 'https://openprice.club';
// 本地验证时可以指向预览地址：OPENPRICE_SOURCE=http://127.0.0.1:3301 node scripts/build.mjs（生成的链接仍写正式网址）
const SOURCE = (process.env.OPENPRICE_SOURCE || SITE).replace(/\/+$/, '');
// 仓库地址跟着仓库走（Actions 里有 GITHUB_REPOSITORY=账号/仓库名），换账号、改仓库名都不用改代码
const [OWNER, REPO] = (process.env.GITHUB_REPOSITORY || 'openprice-club/ai-subscription-prices').split('/');
const PAGES = `https://${OWNER.toLowerCase()}.github.io/${REPO}/`;
const UA = { 'user-agent': `${REPO}-sync (+https://github.com/${OWNER}/${REPO})` };

/** README 列多少个套餐（按有货店铺数排）；网页列全部 */
const TOP_README = 30;
const DELIVERY = [['topup', '代充'], ['account', '成品号'], ['cdk', '卡密'], ['seat', '车位']];
const GUIDES = [
  ['ChatGPT Plus 四种买法怎么选', '/blog/chatgpt-plus-four-ways'],
  ['Claude Code：Max 订阅还是 API 中转站', '/blog/claude-code-max-or-relay'],
  ['OpenPrice 怎么排序、数据怎么来', '/blog/how-we-rank'],
  ['全部指南', '/guide'],
];

async function get(path) {
  const res = await fetch(`${SOURCE}${path}`, { headers: UA, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.text()).replaceAll(SOURCE, SITE);
}

const plansRaw = await get('/open-data/plans.json');
const plansCsv = await get('/open-data/plans.csv');
const relayRaw = await get('/open-data/relay.json');
const plans = JSON.parse(plansRaw);
const relay = JSON.parse(relayRaw);
if (!Array.isArray(plans.plans) || plans.plans.length < 5) throw new Error('plans.json 数据太少，不更新');
if (!Array.isArray(relay.families) || !relay.families.length) throw new Error('relay.json 没有系列数据，不更新');

const yuan = n => (n == null ? '—' : `¥${n >= 100 ? Math.round(n) : Number(n).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1')}`);
const ratio = n => (n == null ? '—' : `${n}x`);
// 用 sv-SE 格式拿到补零的 “YYYY-MM-DD HH:mm”（zh-CN 的月、日不补零，截取会切坏）
const updated = new Date(plans.updatedAt).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false }).slice(0, 16);
const ranked = [...plans.plans].filter(p => p.lowest != null).sort((a, b) => b.inStockShops - a.inStockShops);

const planTable = rows => [
  '| 套餐 | 最低价 | 代充 | 成品号 | 卡密 | 车位 | 有货店铺 |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...rows.map(p => `| [${p.name}](${p.page}) | ${yuan(p.lowest)} | ${DELIVERY.map(([k]) => yuan(p.byDelivery?.[k]?.lowest)).join(' | ')} | ${p.inStockShops} |`),
].join('\n');

const relayTable = [
  '| 模型系列 | 在线中转站 | 最低倍率 | 中位倍率 |',
  '| --- | ---: | ---: | ---: |',
  ...relay.families.map(f => `| ${f.family} | ${f.sites} | ${ratio(f.lowest)} | ${ratio(f.median)} |`),
].join('\n');

const intro = [
  `> ChatGPT Plus、Claude Pro / Max、Gemini、Grok、Cursor 等 AI 订阅在各家卡网（发卡网）的最低价，按代充、成品号、卡密、车位分开列；另附 API 中转站各模型系列的倍率。数据来自 [OpenPrice](${SITE})（AI 订阅比价，每小时采集 ${plans.shops} 家店铺、${plans.offers} 条报价），本仓库每天自动同步一次。`,
  '',
  `数据更新：${updated}（北京时间） · 网页版：[openprice.club](${SITE}) · 许可：CC BY 4.0（署名 OpenPrice，附链接）`,
];

const body = [
  `## 热门 AI 订阅：卡网最低价（前 ${TOP_README} 个，按有货店铺数排）`,
  '',
  planTable(ranked.slice(0, TOP_README)),
  '',
  `全部 ${ranked.length} 个套餐：[${SITE}/subscriptions](${SITE}/subscriptions) · 每条报价的店铺、库存、更新时间都在网页上。`,
  '',
  '## API 中转站：各模型系列倍率',
  '',
  relayTable,
  '',
  `实际倍率 = 每消耗官方 1 美元额度要付的人民币。完整榜单：[${SITE}/relay](${SITE}/relay) · [Claude Code 榜](${SITE}/relay/claude-code) · [Codex 榜](${SITE}/relay/codex)`,
  '',
  '## 数据文件',
  '',
  '- [`data/plans.json`](data/plans.json)、[`data/plans.csv`](data/plans.csv)：每个套餐的最低价、按买法的最低价和店铺数',
  '- [`data/relay.json`](data/relay.json)：中转站各模型系列的在线站数、最低和中位倍率',
  `- 接口说明：[${SITE}/open-data](${SITE}/open-data)`,
  '',
  '## 指南',
  '',
  ...GUIDES.map(([t, p]) => `- [${t}](${SITE}${p})`),
  '',
  '## 口径',
  '',
  '- 卡网价格从各店铺公开的商品页每小时采集，只算有货的报价；按商品名识别买法（代充 / 成品号 / 卡密 / 车位）。',
  '- 不收任何店铺或中转站的钱，不做置顶，列表按价格排。',
  '- 价格仅供参考，购买和售后都在各店铺完成，第三方渠道有封号、退款风险，请先小额试。',
  '',
];

const readme = ['# AI 订阅比价：ChatGPT Plus、Claude、Gemini 卡网最低价与中转站倍率（每日更新）', '', ...intro, '', `在线浏览：[${PAGES}](${PAGES})`, '', ...body].join('\n');

const front = (title, description) => ['---', `title: "${title}"`, `description: "${description.replace(/"/g, '\\"')}"`, '---', ''].join('\n');
const page = [
  front('AI 订阅比价：卡网最低价与中转站倍率（每日更新）', `ChatGPT Plus、Claude、Gemini 等 ${ranked.length} 个 AI 订阅套餐在 ${plans.shops} 家卡网的最低价，分代充、成品号、卡密、车位；附 API 中转站倍率。每日同步自 OpenPrice。`),
  ...intro,
  '',
  `## 全部 ${ranked.length} 个套餐`,
  '',
  planTable(ranked),
  '',
  ...body.slice(body.indexOf('## API 中转站：各模型系列倍率')).map(l => l.replace('(data/', `(https://github.com/${OWNER}/${REPO}/blob/main/data/`)),
].join('\n');

const pagesConfig = [
  'title: AI 订阅比价 · 卡网最低价与中转站倍率',
  'description: ChatGPT Plus、Claude、Gemini、Grok 等 AI 订阅在各家卡网的最低价（代充、成品号、卡密、车位）和 API 中转站倍率，每日同步自 OpenPrice（openprice.club）。',
  'lang: zh-CN',
  'markdown: kramdown',
  'kramdown:',
  '  input: GFM',
  'theme: jekyll-theme-primer',
  'plugins:',
  '  - jekyll-sitemap',
  '  - jekyll-seo-tag',
  '',
].join('\n');

await mkdir('data', { recursive: true });
await mkdir('docs', { recursive: true });
await writeFile('data/plans.json', `${JSON.stringify(plans, null, 2)}\n`);
await writeFile('data/plans.csv', plansCsv);
await writeFile('data/relay.json', `${JSON.stringify(relay, null, 2)}\n`);
await writeFile('README.md', readme);
await writeFile('docs/index.md', page);
await writeFile('docs/_config.yml', pagesConfig);
console.log(`ok：${updated}，${ranked.length} 个套餐，${relay.families.length} 个中转系列`);
