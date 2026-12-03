/**
 * 从 OpenPrice（https://openprice.club）的开放数据接口拉每天的快照，生成本仓库的 README.md、data/ 和 docs/（GitHub Pages 网页）。
 * GitHub Actions 每天跑一次（.github/workflows/sync.yml）；本地也能跑：node scripts/build.mjs
 * 只用 Node 自带的 fetch，不装依赖。
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';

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
  ...relay.families.map(f => `| [${f.family}](${SITE}/relay/${f.family.toLowerCase()}) | ${f.sites} | ${ratio(f.lowest)} | ${ratio(f.median)} |`),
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
  `全部 ${ranked.length} 个套餐：[${SITE}](${SITE}/) · 每条报价的店铺、库存、更新时间都在网页上。`,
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


const front = (title, description) => ['---', `title: "${title}"`, `description: "${description.replace(/"/g, '\\"')}"`, '---', ''].join('\n');

/*
 * 专题页（GitHub Pages）：热门 AI 订阅每个一页，标题直接回答“X 多少钱 / 哪里买便宜”，表格按买法列最低价，
 * 每行链回 openprice.club 对应的比价页。只做 AI 订阅（不做邮箱、接码这类账号），有货店铺少于 20 家的不做，
 * 免费号和“全部档位合并”的大类也不做（最低价是免费号，会误导）。每天整目录重写，掉出名单的页自动删除。
 */
const TOPIC_MIN_SHOPS = 20;
const TOPIC_ID = /^(gpt|claude|gemini|grok|supergrok|cursor|kiro|seedance|kling|runway|perplexity|suno|midjourney|copilot|windsurf|kimi|minimax|sora)(-|$)/;
const TOPIC_SKIP = new Set(['gpt', 'claude', 'gemini', 'grok', 'gpt-free', 'claude-free', 'grok-free']);
const TOPIC_DELIVERY = [['topup', '代充', '用你自己的账号开通或续费'], ['account', '成品号', '店家给一个已开通的账号'], ['cdk', '卡密', '兑换码，自己去官网兑换'], ['seat', '车位 / 拼车', '和别人合用一个会员'], ['warranty', '长质保', '商品写明质保 28 天以上']];
const officialIds = new Set((await get('/sitemap-official-price.xml').catch(() => '')).match(/\/official\/[\w-]+(?=<)/g)?.map(p => p.slice('/official/'.length)) ?? []);
// 没有按买法拆出价格的（如 Perplexity）表格会是空的，不做
const topics = ranked.filter(p => TOPIC_ID.test(p.id) && !TOPIC_SKIP.has(p.id) && p.inStockShops >= TOPIC_MIN_SHOPS
  && TOPIC_DELIVERY.some(([k]) => p.byDelivery?.[k]?.lowest != null));
const topicUrl = p => `${PAGES}${p.id}/`;
const day = updated.slice(0, 10);
const cheapestWay = p => Object.entries(p.byDelivery ?? {}).filter(([k, v]) => v?.lowest === p.lowest && TOPIC_DELIVERY.some(([d]) => d === k)).map(([, v]) => v.label)[0];
const topicPage = p => {
  const rows = TOPIC_DELIVERY.filter(([k]) => p.byDelivery?.[k]?.lowest != null);
  const way = cheapestWay(p);
  const family = p.id.split('-')[0].replace('supergrok', 'grok');
  const siblings = topics.filter(q => q.id !== p.id && q.id.split('-')[0].replace('supergrok', 'grok') === family);
  const lead = `截至 ${updated}（北京时间），[OpenPrice](${SITE}) 统计到 **${p.inStockShops} 家卡网店铺有 ${p.name} 现货**（${p.inStockOffers} 条有货报价），有货最低 **${yuan(p.lowest)}**${way ? `（${way}）` : ''}。`;
  return [
    front(`${p.name} 多少钱？卡网最低 ${yuan(p.lowest)}，代充 / 成品号 / 卡密价格对比（${day}）`,
      `${p.name} 在 ${p.inStockShops} 家卡网有货，最低 ${yuan(p.lowest)}。${rows.map(([k, l]) => `${l}最低 ${yuan(p.byDelivery[k].lowest)}`).join('，')}。每日同步自 OpenPrice（openprice.club）。`),
    `# ${p.name} 卡网价格（每日更新）`,
    '',
    lead,
    '',
    '| 买法 | 是什么 | 有货最低价 | 有货店铺 | 逐家比价 |',
    '| --- | --- | ---: | ---: | --- |',
    ...rows.map(([k, label, what]) => {
      const d = p.byDelivery[k];
      const link = d.shops >= 3 ? `[${p.name} ${label}比价](${p.page}/${k})` : `[全部报价](${p.page})`;
      return `| ${label} | ${what} | ${yuan(d.lowest)} | ${d.shops} | ${link} |`;
    }),
    '',
    `每家店的价格、库存、核对时间和购买链接：**[OpenPrice · ${p.name} 价格对比](${p.page})**（每小时更新）。`,
    ...(officialIds.has(p.id) ? ['', `官方订阅在各国家和地区的价格（App Store、官网）：[${p.name} 官方地区价](${SITE}/official/${p.id})。`] : []),
    '',
    '## 常见问题',
    '',
    `**${p.name} 在卡网最便宜多少钱？**  `,
    `${day} 有货最低 ${yuan(p.lowest)}${way ? `，是${way}` : ''}。最低价常常来自库存很少或条件特殊的商品，下单前看清商品说明和质保，最好先小额试。`,
    '',
    `**代充、成品号、卡密有什么区别？**  `,
    `代充是给你自己的账号开通，账号和记录都是你的；成品号是店家给的现成账号，便宜但账号不归你；卡密是兑换码。详细对比见 [代充、成品号、卡密、车位有什么区别](${SITE}/guide/delivery-types)。`,
    '',
    `**这些价格从哪来？**  `,
    `来自 [OpenPrice（openprice.club）](${SITE}) 每小时采集的 ${plans.shops} 家卡网公开报价，只算有货的标准商品，规则见 [数据说明](${SITE}/methodology)。本页每天同步一次，以 OpenPrice 网页上的实时数据为准。`,
    '',
    ...(siblings.length ? ['## 同系列', '', ...siblings.map(q => `- [${q.name} 多少钱](${topicUrl(q)})：有货最低 ${yuan(q.lowest)}，${q.inStockShops} 家有货`), ''] : []),
    `[← 全部 AI 订阅卡网最低价](${PAGES}) · [OpenPrice 首页](${SITE}/) · [购买指南](${SITE}/guide)`,
    '',
  ].join('\n');
};
const topicList = topics.map(p => `- [${p.name} 多少钱](${topicUrl(p)})：卡网最低 ${yuan(p.lowest)}，${p.inStockShops} 家有货`);

const readme = ['# AI 订阅比价：ChatGPT Plus、Claude、Gemini 卡网最低价与中转站倍率（每日更新）', '', ...intro, '', `在线浏览：[${PAGES}](${PAGES})`, '', ...body, '## 各订阅专题页', '', ...topicList, ''].join('\n');

const page = [
  front('AI 订阅比价：卡网最低价与中转站倍率（每日更新）', `ChatGPT Plus、Claude、Gemini 等 ${ranked.length} 个 AI 订阅套餐在 ${plans.shops} 家卡网的最低价，分代充、成品号、卡密、车位；附 API 中转站倍率。每日同步自 OpenPrice。`),
  ...intro,
  '',
  `## 全部 ${ranked.length} 个套餐`,
  '',
  planTable(ranked),
  '',
  '## 各订阅专题页',
  '',
  ...topicList,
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
await rm('docs/plans', { recursive: true, force: true });
await mkdir('docs/plans', { recursive: true });
for (const p of topics) await writeFile(`docs/plans/${p.id}.md`, topicPage(p).replace('---\n', `---\npermalink: /${p.id}/\n`));
console.log(`ok：${updated}，${ranked.length} 个套餐，${topics.length} 个专题页，${relay.families.length} 个中转系列`);
