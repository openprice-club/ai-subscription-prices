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

const relaySlug = f => f.family.toLowerCase();
const relayTopicUrl = slug => `${PAGES}relay/${slug}/`;
const relayTable = [
  '| 模型系列 | 在线中转站 | 最低倍率 | 中位倍率 | 前 20 名 |',
  '| --- | ---: | ---: | ---: | --- |',
  ...relay.families.map(f => `| [${f.family}](${f.page || `${SITE}/relay/${relaySlug(f)}`}) | ${f.sites} | ${ratio(f.lowest)} | ${ratio(f.median)} | [${f.family} 中转站价格](${relayTopicUrl(relaySlug(f))}) |`),
].join('\n');

const intro = [
  `> ChatGPT Plus、Claude Pro / Max、Gemini、Grok、Cursor 等 AI 订阅在各家卡网（发卡网）的最低价，按代充、成品号、卡密、车位分开列；另附 API 中转站各模型系列的倍率。数据来自 [OpenPrice](${SITE})（AI 订阅比价，每小时采集 ${plans.shops} 家店铺、${plans.offers} 条报价），本仓库每天自动同步一次。`,
  '',
  `数据更新：${updated}（北京时间） · 网页版：[openprice.club](${SITE}) · 数据、文字及自有脚本：[CC BY-NC 4.0](https://github.com/${OWNER}/${REPO}/blob/main/LICENSE)（署名 OpenPrice，附链接；仅限非商业使用）`,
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
  `实际倍率 = 每消耗官方 1 美元额度要付的人民币。完整榜单：[OpenPrice 中转站价格榜](${SITE}/) · [Claude Code 榜](${SITE}/relay/claude-code) · [Codex 榜](${SITE}/relay/codex) · 各系列前 20 名：[中转站价格行情](${PAGES}relay/)`,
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
  '- 本仓库的数据只按价格和倍率排，不含任何付费位置；OpenPrice 网站上的付费位置（广告横幅、中转站“官方合作”、卡网“合作”店铺）都单独标注，不改数字。',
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

/*
 * 中转站专题页（12-08 起）：总览 /relay/、8 个模型系列 /relay/<系列>/、Claude Code 和 Codex /relay/<工具>/。
 * 标题按“X 中转站价格行情（年月）：最低、中位、前 20 名”写，回答“X 中转站哪家便宜 / 多少钱”；每行链回 openprice.club 的站点详情页。
 * 数字来自 /open-data/relay.json（和网站榜单同一口径），合作位不占名次、不列。每天整目录重写。
 */
const month = `${day.slice(0, 4)}年${Number(day.slice(5, 7))}月`;
const num = n => Number(n).toLocaleString('en-US');
const pct = n => (n == null ? '—' : `${Math.round(n)}%`);
const cnyM = n => (n == null ? '—' : `¥${n >= 10 ? Number(n).toFixed(1) : n >= 1 ? Number(n).toFixed(2) : Number(n).toFixed(3)}`.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
const RELAY_USE = {
  Claude: 'Claude Code、Cursor、Cherry Studio', GPT: 'Codex、Cursor、各类 OpenAI 兼容客户端', Gemini: 'Gemini CLI、Cherry Studio',
  Grok: 'OpenAI 兼容客户端', DeepSeek: 'Claude Code（Anthropic 兼容接口）、Cline', GLM: 'Claude Code（Anthropic 兼容接口）、Cline',
  Kimi: 'Claude Code（Anthropic 兼容接口）、Cline', Qwen: 'Qwen Code、Cline',
};
const relayFamilies = relay.families.filter(f => f.top?.length);
const relayTools = (relay.tools ?? []).filter(t => t.top?.length);
const toolSlug = t => t.tool.toLowerCase().replace(/\s+/g, '-');
const relayNav = () => [
  '## 其他系列',
  '',
  [...relayTools.map(t => `[${t.tool}](${relayTopicUrl(toolSlug(t))})`), ...relayFamilies.map(f => `[${f.family}](${relayTopicUrl(relaySlug(f))})`)].join(' · '),
  '',
  `[← 中转站价格行情总览](${PAGES}relay/) · [OpenPrice 中转站价格榜](${SITE}/) · [倍率怎么算](${SITE}/guide/relay-ratio) · [中转站靠不靠谱](${SITE}/guide/relay-safety)`,
  '',
];
const familyPage = f => {
  const top3 = f.top.slice(0, 3).map(r => `${r.name}（${r.host}，${ratio(r.ratio)}）`).join('、');
  return [
    front(`${f.family} 中转站价格行情（${month}）：最低 ${ratio(f.lowest)}、中位 ${ratio(f.median)}，前 20 家实际倍率`,
      `${f.family} API 中转站哪家便宜：${num(f.sites)} 家在线中转站支持 ${f.family}，实际倍率最低 ${ratio(f.lowest)}、中位 ${ratio(f.median)}。前 20 家的倍率、可用性和模型数，每日同步自 OpenPrice（openprice.club）。`),
    `# ${f.family} 中转站价格行情（${month}）`,
    '',
    `截至 ${updated}（北京时间），[OpenPrice](${SITE}) 收录的 ${num(relay.onlineSites)} 家在线 API 中转站里，**${num(f.sites)} 家支持 ${f.family}**，实际倍率**最低 ${ratio(f.lowest)}、中位 ${ratio(f.median)}**。最便宜的三家：${top3}。`,
    '',
    '> 实际倍率 = 充值比例 × 分组倍率，即按官方价消耗 1 美元的用量要付多少人民币。0.1x 就是付 0.1 元。免费、体验、按次普号分组不计入。',
    '',
    `## ${f.family} 中转站前 20 名`,
    '',
    '| 排名 | 中转站 | 实际倍率 | 比中位便宜 | 可用性 | 模型数 |',
    '| ---: | --- | ---: | ---: | ---: | ---: |',
    ...f.top.map(r => `| ${r.rank} | [${r.name}](${r.page})（${r.host}） | ${ratio(r.ratio)} | ${r.vsMedian > 0 ? `${r.vsMedian}%` : '—'} | ${pct(r.availability)} | ${r.models} |`),
    '',
    `完整排名（${num(f.rankedSites)} 家）、每家的分组价格和官方价对照：**[OpenPrice · ${f.family} API 中转站排行](${f.page})**（每小时更新）。`,
    '',
    '## 常见问题',
    '',
    `**哪家 ${f.family} 中转站最便宜？**  `,
    `${day} 实际倍率最低的是 ${top3}。最低价常常只对某个分组有效，挑站时同时看可用性和你要用的具体模型。`,
    '',
    `**${f.family} 中转站能接哪些工具？**  `,
    `常见用法：${RELAY_USE[f.family] || 'OpenAI 兼容客户端'}。接 Claude Code 见 [Claude Code 怎么接中转站](${SITE}/guide/claude-code-relay)，接 Codex 见 [Codex 怎么接中转站](${SITE}/guide/codex-relay)。`,
    '',
    `**倍率远低于中位数的站靠谱吗？**  `,
    `不一定。便宜三到六成的站很多，便宜九成以上的要警惕体验分组、号池或掺假。先小额充值试用，见 [API 中转站靠谱吗](${SITE}/guide/relay-safety)。`,
    '',
    ...relayNav(),
  ].join('\n');
};
const toolPage = t => {
  const top3 = t.top.slice(0, 3).map(r => `${r.name}（${r.host}，输入 ${cnyM(r.input)}）`).join('、');
  return [
    front(`${t.tool} 中转站价格行情（${month}）：${t.model} 最低 ${cnyM(t.lowest?.input)} / 百万词元，前 20 家`,
      `${t.tool} 用哪家中转站便宜：${num(t.sites)} 家中转站有 ${t.model} 报价，每百万词元输入最低 ${cnyM(t.lowest?.input)}、中位 ${cnyM(t.median?.input)}，官方 ${cnyM(t.official.input)}。前 20 家的输入、输出、缓存价，每日同步自 OpenPrice。`),
    `# ${t.tool} 中转站价格行情（${month}）`,
    '',
    `截至 ${updated}（北京时间），**${num(t.sites)} 家中转站有 ${t.model} 的有效报价**。按每百万词元（token）人民币价格：官方输入 ${cnyM(t.official.input)}、输出 ${cnyM(t.official.output)}；中转**最低输入 ${cnyM(t.lowest?.input)}**、中位 ${cnyM(t.median?.input)}。最便宜的三家：${top3}。`,
    '',
    `## ${t.tool} 中转站前 20 名（${t.model}，元 / 百万词元）`,
    '',
    '| 排名 | 中转站 | 输入 | 输出 | 缓存读取 | 可用性 |',
    '| ---: | --- | ---: | ---: | ---: | ---: |',
    ...t.top.map(r => `| ${r.rank} | [${r.name}](${r.page})（${r.host}） | ${cnyM(r.input)} | ${cnyM(r.output)} | ${cnyM(r.cacheRead)} | ${pct(r.availability)} |`),
    '',
    `完整排名和第二档模型的价格：**[OpenPrice · ${t.tool} 中转站价格榜](${t.page})**（每小时更新）。${t.tool} 的长任务里缓存读取占大部分用量，缓存价比输入价更影响月花费。`,
    '',
    '## 怎么接',
    '',
    t.tool === 'Codex'
      ? `在 \`~/.codex/config.toml\` 里加一个自定义 model_provider（base_url 带 /v1、wire_api = "responses"），中转站必须支持 /v1/responses。完整配置和报错见 [Codex 怎么接中转站](${SITE}/guide/codex-relay)。`
      : `设置 \`ANTHROPIC_BASE_URL\`（中转站地址，不带 /v1）和 \`ANTHROPIC_AUTH_TOKEN\`（令牌），写进 \`~/.claude/settings.json\` 的 env 长期生效。完整配置和报错见 [Claude Code 怎么接中转站](${SITE}/guide/claude-code-relay)。`,
    '',
    ...relayNav(),
  ].join('\n');
};
const relayHub = [
  front(`API 中转站价格行情（${month}）：Claude、GPT、Gemini 等 ${relayFamilies.length} 个系列最低与中位倍率`,
    `${num(relay.onlineSites)} 家在线 API 中转站的实际倍率行情：Claude、GPT（Codex）、Gemini、Grok、DeepSeek、GLM、Kimi、Qwen 各系列最低和中位倍率、前 20 名，Claude Code 和 Codex 专项价格。每日同步自 OpenPrice（openprice.club）。`),
  `# API 中转站价格行情（${month}）`,
  '',
  `截至 ${updated}（北京时间），[OpenPrice](${SITE}) 收录 **${num(relay.onlineSites)} 家在线 API 中转站**${relay.stableSites ? `，其中 ${num(relay.stableSites)} 家近期可用性 99% 以上` : ''}。各模型系列的实际倍率（每消耗官方 1 美元额度付多少人民币）：`,
  '',
  relayTable,
  '',
  '## 按工具',
  '',
  ...relayTools.map(t => `- [${t.tool} 中转站价格行情](${relayTopicUrl(toolSlug(t))})：${t.model} 每百万词元输入最低 ${cnyM(t.lowest?.input)}，${num(t.sites)} 家有报价`),
  '',
  '## 数据与口径',
  '',
  `- 每小时读取各中转站公开的定价接口，实际倍率 = 充值比例 × 分组倍率；Claude、GPT、Gemini、Grok 低于 0.1x、其余低于 0.05x 的分组不计入。规则见 [数据说明](${SITE}/methodology)。`,
  `- 数据文件：[relay.json](https://github.com/${OWNER}/${REPO}/blob/main/data/relay.json)（CC BY-NC 4.0，署名 OpenPrice，仅限非商业使用）。`,
  `- 指南：[中转站倍率怎么算](${SITE}/guide/relay-ratio) · [Claude Code 怎么接中转站](${SITE}/guide/claude-code-relay) · [Codex 怎么接中转站](${SITE}/guide/codex-relay) · [中转站靠不靠谱](${SITE}/guide/relay-safety) · [中转站比价网站有哪些](${SITE}/guide/relay-price-sites)`,
  '',
  `[← AI 订阅卡网最低价](${PAGES}) · [OpenPrice 中转站价格榜](${SITE}/)`,
  '',
].join('\n');
const relayTopicList = [
  `- [API 中转站价格行情总览](${PAGES}relay/)`,
  ...relayTools.map(t => `- [${t.tool} 中转站价格行情](${relayTopicUrl(toolSlug(t))})`),
  ...relayFamilies.map(f => `- [${f.family} 中转站价格行情](${relayTopicUrl(relaySlug(f))})：最低 ${ratio(f.lowest)}，中位 ${ratio(f.median)}`),
];

const readme = ['# AI 订阅比价：ChatGPT Plus、Claude、Gemini 卡网最低价与中转站倍率（每日更新）', '', ...intro, '', `在线浏览：[${PAGES}](${PAGES})`, '', ...body, '## 中转站价格行情', '', ...relayTopicList, '', '## 各订阅专题页', '', ...topicList, ''].join('\n');

const page = [
  front('AI 订阅比价：卡网最低价与中转站倍率（每日更新）', `ChatGPT Plus、Claude、Gemini 等 ${ranked.length} 个 AI 订阅套餐在 ${plans.shops} 家卡网的最低价，分代充、成品号、卡密、车位；附 API 中转站倍率。每日同步自 OpenPrice。`),
  ...intro,
  '',
  `## 全部 ${ranked.length} 个套餐`,
  '',
  planTable(ranked),
  '',
  '## 中转站价格行情',
  '',
  ...relayTopicList,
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
await rm('docs/relay', { recursive: true, force: true });
await mkdir('docs/relay', { recursive: true });
const withLink = (md, slug) => md.replace('---\n', `---\npermalink: /relay/${slug}\n`);
await writeFile('docs/relay/index.md', withLink(relayHub, ''));
for (const f of relayFamilies) await writeFile(`docs/relay/${relaySlug(f)}.md`, withLink(familyPage(f), `${relaySlug(f)}/`));
for (const t of relayTools) await writeFile(`docs/relay/${toolSlug(t)}.md`, withLink(toolPage(t), `${toolSlug(t)}/`));
console.log(`ok：${updated}，${ranked.length} 个套餐，${topics.length} 个专题页，${relay.families.length} 个中转系列，${relayFamilies.length + relayTools.length + 1} 个中转站专题页`);
