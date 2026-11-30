/**
 * Elio 的博客配置。正式地址：jy.遮阳帽.space。
 * 中文域名写为 ASCII / Punycode，避免 DNS、证书和邮件跳转的兼容问题。
 */
/** @typedef {{ name: string, url: string, description: string, color: string, kind?: 'friend' | 'reference', avatar?: string, rss?: string }} Friend */
const config = {
  title: '具野 · Elio',
  subtitle: '让代码走进真实世界',
  description: 'Elio 的个人博客，记录软件工程、嵌入式与具身智能方向的学习实践，也收藏阅读与日常。',
  author: 'Elio',
  bio: 'UESTC 大三在读 · 王同学\n软件工程 · 嵌入式 · 具身智能\n让代码走进真实世界。',
  introduction: '我是 Elio，也可以叫我王同学。目前就读于电子科技大学（UESTC），大三在读，主要学习与探索软件工程、嵌入式和具身智能方向。我关注软件如何连接硬件，让系统在真实环境中感知、决策与行动；也在这里记录学习过程、实践中的问题，以及阅读和生活带来的新想法。',
  url: 'https://jy.xn--wut303ivvd.space',
  displayDomain: 'jy.遮阳帽.space',
  base: '/',
  language: 'zh-CN',
  timezone: 'Asia/Shanghai',
  // 用户指定的纪念计时起点；建站上线日另行统计。
  journeyStartedAt: '2025-03-26T00:00:00+08:00',
  launchedAt: '2026-10-25T00:00:00+08:00',
  hero: {
    eyebrow: 'SOFTWARE · EMBEDDED SYSTEMS · EMBODIED AI',
    title: '让代码，走进真实世界。',
    description: '从软件到硬件，从感知到行动。记录探索，也认真生活。',
    image: '',
    background: '#dce9e3',
  },
  avatar: '/images/elio-avatar.webp',
  logo: '/images/brand-logo.jpg',
  github: 'https://github.com/Trouble-dealer',
  email: 'elio.ashling@gmail.com',
  postsPerPage: 4,
  friends: /** @type {Friend[]} */ ([
    { name: 'Cyril Fan', url: 'https://cyril-fan.top/', description: 'Cosmic style', avatar: 'https://cyril-fan.top/avatar/avatar.png', rss: 'https://cyril-fan.top/rss.xml', kind: 'friend', color: '#e5e4f2' },
    { name: 'VYS3N', url: 'https://VYS3N.github.io/', description: 'Sliver Bullet', avatar: 'https://VYS3N.github.io/images/avatar.webp', rss: 'https://VYS3N.github.io/rss.xml', kind: 'friend', color: '#dde6ef' },
    { name: 'Roy Zhao', url: 'https://royzhao.cn/', description: '🏔️', avatar: 'https://royzhao.cn/avatar/avatar.png', rss: 'https://royzrh.github.io/rss.xml', kind: 'friend', color: '#e1e9e4' },
    { name: 'Firefly', url: 'https://github.com/CuteLeaf/Firefly', description: '清新美观的 Astro 博客主题，也是本站的设计参考。', color: '#dce9e3' },
    { name: 'Hyde Blog', url: 'https://seasir.top/', description: '基于 Firefly 的二创博客，本站的另一处灵感来源。', color: '#e9e3d9' },
    { name: 'Astro', url: 'https://astro.build/', description: '本站使用的静态网站框架。', color: '#e3e0ed' },
  ]),
};

// GitHub Actions 在构建时自动推导 github.io 地址；自定义域名优先在上面填写。
export const siteConfig = {
  ...config,
  revision: process.env.GITHUB_SHA || '',
  url: process.env.BLOG_SITE_URL || config.url,
  base: process.env.BLOG_BASE_PATH || config.base,
};
