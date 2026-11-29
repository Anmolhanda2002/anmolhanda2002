import fs from "node:fs";
import path from "node:path";

const USERNAME = process.env.GITHUB_REPOSITORY_OWNER || "Anmolhanda2002";
const TOKEN = process.env.GITHUB_TOKEN || "";
const SEED_MODE = process.argv.includes("--seed");
const ASSETS_DIR = path.resolve(process.cwd(), "assets");

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function formatNumber(n) {
  if (typeof n !== "number" || Number.isNaN(n)) return "--";
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

function computeStreaks(weeks = []) {
  const days = weeks.flatMap((w) => w.contributionDays || []);
  let longest = 0;
  let running = 0;
  for (const d of days) {
    if (d.contributionCount > 0) {
      running += 1;
      if (running > longest) longest = running;
    } else {
      running = 0;
    }
  }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].contributionCount > 0) {
      current += 1;
    } else if (i === days.length - 1) {
      // Allow today to still have 0 contributions without breaking yesterday's streak
      continue;
    } else {
      break;
    }
  }
  return { current, longest };
}

async function fetchGitHubStats(login, token) {
  const query = `
    query ($login: String!) {
      user(login: $login) {
        name
        followers { totalCount }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
          totalCount
          nodes {
            stargazerCount
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          restrictedContributionsCount
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": `${login}-profile-stats`,
    },
    body: JSON.stringify({ query, variables: { login } }),
  });

  if (!response.ok) {
    throw new Error(`GitHub GraphQL error: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }

  const user = payload.data?.user;
  if (!user) {
    throw new Error(`GitHub user '${login}' not found`);
  }

  const repos = user.repositories?.nodes || [];
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);
  const contrib = user.contributionsCollection || {};
  const totalCommits =
    (contrib.totalCommitContributions || 0) + (contrib.restrictedContributionsCount || 0);
  const totalPRs = contrib.totalPullRequestContributions || 0;
  const totalIssues = contrib.totalIssueContributions || 0;
  const calendar = contrib.contributionCalendar || {};
  const totalContributions = calendar.totalContributions || 0;
  const streaks = computeStreaks(calendar.weeks || []);

  const langTotals = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      const prev = langTotals.get(name) || {
        name,
        color: edge.node?.color || "#38BDF8",
        size: 0,
      };
      prev.size += edge.size || 0;
      langTotals.set(name, prev);
    }
  }

  const totalLangBytes = Array.from(langTotals.values()).reduce((s, l) => s + l.size, 0);
  const topLangs = Array.from(langTotals.values())
    .sort((a, b) => b.size - a.size)
    .slice(0, 6)
    .map((l) => ({
      name: l.name,
      color: l.color || "#38BDF8",
      pct: totalLangBytes > 0 ? Number(((l.size / totalLangBytes) * 100).toFixed(1)) : 0,
    }));

  return {
    isLive: true,
    login,
    totalStars,
    totalCommits,
    totalPRs,
    totalIssues,
    totalRepos: user.repositories?.totalCount || 0,
    followers: user.followers?.totalCount || 0,
    totalContributions,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    topLangs,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
}

function getSeedData(login) {
  return {
    isLive: false,
    login,
    totalStars: null,
    totalCommits: null,
    totalPRs: null,
    totalIssues: null,
    totalRepos: null,
    followers: null,
    totalContributions: null,
    currentStreak: null,
    longestStreak: null,
    topLangs: [
      { name: "JavaScript", color: "#F7DF1E", pct: 38.0 },
      { name: "TypeScript / React", color: "#38BDF8", pct: 24.0 },
      { name: "Python", color: "#3572A5", pct: 16.0 },
      { name: "PHP / WHMCS", color: "#8892BF", pct: 10.0 },
      { name: "HTML5 & CSS3", color: "#E34F26", pct: 12.0 },
    ],
    updatedAt: "Auto-syncs on push",
  };
}

function renderStatsSvg(data) {
  const stars = data.isLive ? formatNumber(data.totalStars) : "Live";
  const commits = data.isLive ? formatNumber(data.totalCommits) : "Live";
  const prs = data.isLive ? formatNumber(data.totalPRs) : "Live";
  const issues = data.isLive ? formatNumber(data.totalIssues) : "Live";
  const repos = data.isLive ? formatNumber(data.totalRepos) : "Live";
  const contrib = data.isLive ? formatNumber(data.totalContributions) : "Auto";
  const curStreak = data.isLive ? `${data.currentStreak}d` : "Sync";
  const maxStreak = data.isLive ? `${data.longestStreak}d` : "Ready";
  const statusText = data.isLive
    ? `Live GitHub API • Updated ${data.updatedAt}`
    : "Initial Card • Live stats sync automatically on GitHub Action run";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 230" width="540" height="230" role="img" aria-label="${escapeXml(data.login)} GitHub Stats">
  <defs>
    <linearGradient id="stRing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="50%" stop-color="#818CF8" />
      <stop offset="100%" stop-color="#34D399" />
    </linearGradient>
    <style>
      .sans { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
      .mono { font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace; }
      .hdr { font-size: 14px; font-weight: 700; fill: #38BDF8; }
      .lbl { font-size: 12.5px; fill: #94A3B8; }
      .val { font-size: 13.5px; font-weight: 700; fill: #F8FAFC; }
      @keyframes ringDraw {
        0% { stroke-dashoffset: 220; }
        100% { stroke-dashoffset: 38; }
      }
      @keyframes glowPulse {
        0%, 100% { opacity: 0.75; }
        50% { opacity: 1; }
      }
      .ring-anim { stroke-dasharray: 220; animation: ringDraw 1.8s ease-out forwards; }
      .flame { animation: glowPulse 2s ease-in-out infinite; }
    </style>
  </defs>

  <rect x="1" y="1" width="538" height="228" rx="14" fill="#0B1120" stroke="#1E293B" stroke-width="1.5" />
  <text x="24" y="32" class="mono hdr">📊 ${escapeXml(data.login)}&apos;s GitHub Overview</text>
  <text x="516" y="32" text-anchor="end" class="mono" font-size="10.5" fill="#64748B">GitHub GraphQL</text>

  <!-- Left Metrics Column -->
  <g transform="translate(24, 56)">
    <text x="0" y="14" class="sans lbl">⭐ Total Stars Earned</text>
    <text x="275" y="14" text-anchor="end" class="mono val">${escapeXml(stars)}</text>

    <text x="0" y="42" class="sans lbl">💻 Total Commits (Year)</text>
    <text x="275" y="42" text-anchor="end" class="mono val">${escapeXml(commits)}</text>

    <text x="0" y="70" class="sans lbl">🔀 Pull Requests</text>
    <text x="275" y="70" text-anchor="end" class="mono val">${escapeXml(prs)}</text>

    <text x="0" y="98" class="sans lbl">🐛 Issues Opened</text>
    <text x="275" y="98" text-anchor="end" class="mono val">${escapeXml(issues)}</text>

    <text x="0" y="126" class="sans lbl">📦 Owned Repositories</text>
    <text x="275" y="126" text-anchor="end" class="mono val">${escapeXml(repos)}</text>
  </g>

  <!-- Vertical Divider -->
  <line x1="326" y1="52" x2="326" y2="188" stroke="#1E293B" stroke-width="1.2" />

  <!-- Right Streak & Contributions Gauge -->
  <g transform="translate(432, 108)">
    <circle cx="0" cy="0" r="35" fill="none" stroke="#1E293B" stroke-width="6" />
    <circle class="ring-anim" cx="0" cy="0" r="35" fill="none" stroke="url(#stRing)" stroke-width="6" stroke-linecap="round" transform="rotate(-90)" />
    <text x="0" y="-2" text-anchor="middle" class="mono" font-size="16" font-weight="700" fill="#F8FAFC">${escapeXml(contrib)}</text>
    <text x="0" y="14" text-anchor="middle" class="mono" font-size="9.5" fill="#7DD3FC">CONTRIBS</text>
  </g>

  <text x="382" y="176" text-anchor="middle" class="mono flame" font-size="11.5" fill="#34D399">🔥 Current: ${escapeXml(curStreak)}</text>
  <text x="480" y="176" text-anchor="middle" class="mono" font-size="11.5" fill="#A5B4FC">🏆 Best: ${escapeXml(maxStreak)}</text>

  <!-- Footer -->
  <line x1="24" y1="198" x2="516" y2="198" stroke="#1E293B" stroke-width="1" />
  <text x="24" y="216" class="mono" font-size="10.5" fill="#64748B">${escapeXml(statusText)}</text>
</svg>
`;
}

function renderLangsSvg(data) {
  const langs = data.topLangs;
  const totalBarWidth = 412;
  let offset = 0;

  const stackedSegments = langs
    .map((l) => {
      const w = Math.max(4, (l.pct / 100) * totalBarWidth);
      const seg = `<rect x="${offset.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="10" fill="${escapeXml(l.color)}" />`;
      offset += w;
      return seg;
    })
    .join("");

  const rows = langs
    .map((l, idx) => {
      const col = idx % 2 === 0 ? 24 : 242;
      const row = Math.floor(idx / 2) * 34 + 94;
      const barMax = 180;
      const barW = Math.max(8, (l.pct / 100) * barMax);
      return `<g transform="translate(${col}, ${row})">
        <circle cx="5" cy="5" r="4.5" fill="${escapeXml(l.color)}" />
        <text x="16" y="9" class="sans" font-size="12" font-weight="600" fill="#E2E8F0">${escapeXml(l.name)}</text>
        <text x="184" y="9" text-anchor="end" class="mono" font-size="11" fill="#94A3B8">${l.pct}%</text>
        <rect x="0" y="16" width="${barMax}" height="5" rx="2.5" fill="#1E293B" />
        <rect class="bar-fill" x="0" y="16" width="${barW.toFixed(1)}" height="5" rx="2.5" fill="${escapeXml(l.color)}" />
      </g>`;
    })
    .join("\n  ");

  const footer = data.isLive
    ? `Calculated from ${data.totalRepos} owned repositories`
    : "Profile Stack Baseline • Live repo breakdown syncs on push";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 230" width="460" height="230" role="img" aria-label="${escapeXml(data.login)} Most Used Languages">
  <defs>
    <clipPath id="stackedClip">
      <rect x="24" y="54" width="${totalBarWidth}" height="10" rx="5" />
    </clipPath>
    <style>
      .sans { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
      .mono { font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace; }
      @keyframes growBar {
        from { transform: scaleX(0); }
        to { transform: scaleX(1); }
      }
      .bar-fill { transform-box: fill-box; transform-origin: left; animation: growBar 1.2s ease-out forwards; }
    </style>
  </defs>

  <rect x="1" y="1" width="458" height="228" rx="14" fill="#0B1120" stroke="#1E293B" stroke-width="1.5" />
  <text x="24" y="32" class="mono" font-size="14" font-weight="700" fill="#A5B4FC">💻 Most Used Languages</text>

  <!-- Stacked Language Bar -->
  <g clip-path="url(#stackedClip)">
    <g transform="translate(24, 54)">
      ${stackedSegments}
    </g>
  </g>

  ${rows}

  <line x1="24" y1="198" x2="436" y2="198" stroke="#1E293B" stroke-width="1" />
  <text x="24" y="216" class="mono" font-size="10.5" fill="#64748B">${escapeXml(footer)}</text>
</svg>
`;
}

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  let data;
  if (!SEED_MODE && TOKEN) {
    data = await fetchGitHubStats(USERNAME, TOKEN);
  } else {
    data = getSeedData(USERNAME);
  }

  fs.writeFileSync(path.join(ASSETS_DIR, "github-stats.svg"), renderStatsSvg(data), "utf8");
  fs.writeFileSync(path.join(ASSETS_DIR, "top-langs.svg"), renderLangsSvg(data), "utf8");
  console.log(`Generated stats SVGs for ${USERNAME} (live=${data.isLive})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
