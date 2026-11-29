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
  let activeDays = 0;
  for (const d of days) {
    if (d.contributionCount > 0) {
      activeDays += 1;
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
      continue;
    } else {
      break;
    }
  }
  const weeklyTotals = weeks.map((w) =>
    (w.contributionDays || []).reduce((sum, d) => sum + (d.contributionCount || 0), 0)
  );
  const peakWeek = weeklyTotals.length ? Math.max(...weeklyTotals) : 0;
  return { current, longest, activeDays, weeklyTotals, peakWeek };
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
    activeDays: streaks.activeDays,
    peakWeek: streaks.peakWeek,
    weeklyTotals: streaks.weeklyTotals,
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
    activeDays: null,
    peakWeek: null,
    weeklyTotals: [4, 7, 5, 11, 9, 14, 12, 18, 15, 22, 19, 25, 21, 28, 24, 30, 26, 33, 29, 36, 31, 38, 35, 42],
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
    ? `LIVE TELEMETRY // Updated ${data.updatedAt}`
    : "INITIAL TELEMETRY // Live metrics sync automatically via GitHub Actions";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 245" width="540" height="245" role="img" aria-label="${escapeXml(data.login)} GitHub Stats">
  <defs>
    <linearGradient id="stRing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="50%" stop-color="#818CF8" />
      <stop offset="100%" stop-color="#34D399" />
    </linearGradient>
    <style>
      .sans { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
      .mono { font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace; }
      .hdr { font-size: 13.5px; font-weight: 700; fill: #38BDF8; }
      .lbl { font-size: 12.5px; fill: #94A3B8; }
      .val { font-size: 13.5px; font-weight: 700; fill: #F8FAFC; }
      @keyframes ringDraw { 0% { stroke-dashoffset: 230; } 100% { stroke-dashoffset: 38; } }
      @keyframes glowPulse { 0%, 100% { opacity: 0.72; } 50% { opacity: 1; } }
      .ring-anim { stroke-dasharray: 230; animation: ringDraw 1.8s ease-out forwards; }
      .flame { animation: glowPulse 2s ease-in-out infinite; }
    </style>
  </defs>

  <rect x="1" y="1" width="538" height="243" rx="16" fill="#070C18" stroke="#1E3A5F" stroke-width="1.5" />
  <g stroke="#38BDF8" stroke-width="1.6" fill="none" opacity="0.65">
    <path d="M10 24 V10 H24" /><path d="M516 10 H530 V24" />
    <path d="M10 221 V235 H24" /><path d="M516 235 H530 V221" />
  </g>

  <text x="24" y="34" class="mono hdr">📊 ${escapeXml(data.login)} // GITHUB TELEMETRY</text>
  <text x="516" y="34" text-anchor="end" class="mono" font-size="10.5" fill="#34D399">● GRAPHQL</text>

  <g transform="translate(24, 58)">
    <rect x="0" y="0" width="286" height="26" rx="6" fill="#0B1324" />
    <text x="10" y="17" class="sans lbl">⭐ Total Stars Earned</text>
    <text x="276" y="17" text-anchor="end" class="mono val">${escapeXml(stars)}</text>

    <rect x="0" y="31" width="286" height="26" rx="6" fill="#0B1324" />
    <text x="10" y="48" class="sans lbl">💻 Total Commits (Year)</text>
    <text x="276" y="48" text-anchor="end" class="mono val">${escapeXml(commits)}</text>

    <rect x="0" y="62" width="286" height="26" rx="6" fill="#0B1324" />
    <text x="10" y="79" class="sans lbl">🔀 Pull Requests</text>
    <text x="276" y="79" text-anchor="end" class="mono val">${escapeXml(prs)}</text>

    <rect x="0" y="93" width="286" height="26" rx="6" fill="#0B1324" />
    <text x="10" y="110" class="sans lbl">🐛 Issues Opened</text>
    <text x="276" y="110" text-anchor="end" class="mono val">${escapeXml(issues)}</text>

    <rect x="0" y="124" width="286" height="26" rx="6" fill="#0B1324" />
    <text x="10" y="141" class="sans lbl">📦 Owned Repositories</text>
    <text x="276" y="141" text-anchor="end" class="mono val">${escapeXml(repos)}</text>
  </g>

  <line x1="328" y1="54" x2="328" y2="205" stroke="#1E293B" stroke-width="1.2" />

  <g transform="translate(432, 112)">
    <circle cx="0" cy="0" r="38" fill="none" stroke="#1E293B" stroke-width="6.5" />
    <circle class="ring-anim" cx="0" cy="0" r="38" fill="none" stroke="url(#stRing)" stroke-width="6.5" stroke-linecap="round" transform="rotate(-90)" />
    <text x="0" y="-2" text-anchor="middle" class="mono" font-size="16" font-weight="700" fill="#F8FAFC">${escapeXml(contrib)}</text>
    <text x="0" y="14" text-anchor="middle" class="mono" font-size="9.5" fill="#7DD3FC">CONTRIBS</text>
  </g>

  <rect x="344" y="168" width="84" height="26" rx="6" fill="#064E3B" />
  <text x="386" y="185" text-anchor="middle" class="mono flame" font-size="10.8" font-weight="700" fill="#34D399">🔥 ${escapeXml(curStreak)}</text>
  <rect x="436" y="168" width="84" height="26" rx="6" fill="#1E1B4B" />
  <text x="478" y="185" text-anchor="middle" class="mono" font-size="10.8" font-weight="700" fill="#A5B4FC">🏆 ${escapeXml(maxStreak)}</text>

  <line x1="24" y1="214" x2="516" y2="214" stroke="#1E293B" stroke-width="1" />
  <text x="24" y="231" class="mono" font-size="10" fill="#64748B">${escapeXml(statusText)}</text>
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
      const row = Math.floor(idx / 2) * 36 + 94;
      const barMax = 186;
      const barW = Math.max(8, (l.pct / 100) * barMax);
      return `<g transform="translate(${col}, ${row})">
        <circle cx="5" cy="5" r="4.5" fill="${escapeXml(l.color)}" />
        <text x="16" y="9" class="sans" font-size="12" font-weight="600" fill="#E2E8F0">${escapeXml(l.name)}</text>
        <text x="186" y="9" text-anchor="end" class="mono" font-size="11" fill="#94A3B8">${l.pct}%</text>
        <rect x="0" y="16" width="${barMax}" height="5.5" rx="2.75" fill="#1E293B" />
        <rect class="bar-fill" x="0" y="16" width="${barW.toFixed(1)}" height="5.5" rx="2.75" fill="${escapeXml(l.color)}" />
      </g>`;
    })
    .join("\n  ");

  const footer = data.isLive
    ? `COMPUTED FROM ${data.totalRepos} OWNED REPOSITORIES`
    : "STACK BASELINE // Live repo language breakdown syncs on push";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 245" width="460" height="245" role="img" aria-label="${escapeXml(data.login)} Most Used Languages">
  <defs>
    <clipPath id="stackedClip">
      <rect x="24" y="54" width="${totalBarWidth}" height="10" rx="5" />
    </clipPath>
    <style>
      .sans { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
      .mono { font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace; }
      @keyframes growBar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
      .bar-fill { transform-box: fill-box; transform-origin: left; animation: growBar 1.2s ease-out forwards; }
    </style>
  </defs>

  <rect x="1" y="1" width="458" height="243" rx="16" fill="#070C18" stroke="#1E3A5F" stroke-width="1.5" />
  <g stroke="#818CF8" stroke-width="1.6" fill="none" opacity="0.65">
    <path d="M10 24 V10 H24" /><path d="M436 10 H450 V24" />
    <path d="M10 221 V235 H24" /><path d="M436 235 H450 V221" />
  </g>
  <text x="24" y="34" class="mono" font-size="13.5" font-weight="700" fill="#A5B4FC">💻 LANGUAGE TELEMETRY</text>

  <g clip-path="url(#stackedClip)">
    <g transform="translate(24, 54)">
      ${stackedSegments}
    </g>
  </g>

  ${rows}

  <line x1="24" y1="214" x2="436" y2="214" stroke="#1E293B" stroke-width="1" />
  <text x="24" y="231" class="mono" font-size="10" fill="#64748B">${escapeXml(footer)}</text>
</svg>
`;
}

function renderActivityPulseSvg(data) {
  const series = data.weeklyTotals?.length ? data.weeklyTotals : [0, 1, 0, 2];
  const maxVal = Math.max(1, ...series);
  const left = 36;
  const right = 1004;
  const top = 66;
  const bottom = 158;
  const width = right - left;
  const height = bottom - top;

  const points = series.map((val, idx) => {
    const x =
      series.length === 1
        ? left + width / 2
        : left + (idx / (series.length - 1)) * width;
    const y = bottom - (val / maxVal) * height;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const polylinePoints = points.map((p) => `${p[0]},${p[1]}`).join(" ");
  const areaPoints = `${left},${bottom} ${polylinePoints} ${right},${bottom}`;

  const activeText = data.isLive ? `${data.activeDays}d` : "Auto";
  const peakText = data.isLive ? `${data.peakWeek}/wk` : "Sync";
  const totalText = data.isLive ? `${formatNumber(data.totalContributions)}` : "Live";
  const footer = data.isLive
    ? `52-Week Contribution Velocity • Peak ${data.peakWeek} commits/wk • ${data.activeDays} active days`
    : "Initial Velocity Waveform • Live 52-week contribution curve syncs on GitHub Action run";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 205" width="1040" height="205" role="img" aria-label="${escapeXml(data.login)} Contribution Activity Pulse">
  <defs>
    <linearGradient id="pulseFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.38" />
      <stop offset="100%" stop-color="#38BDF8" stop-opacity="0.0" />
    </linearGradient>
    <linearGradient id="pulseLine" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="50%" stop-color="#818CF8" />
      <stop offset="100%" stop-color="#34D399" />
    </linearGradient>
    <style>
      .mono { font-family: 'JetBrains Mono', 'Fira Code', Consolas, monospace; }
      @keyframes scanSweep {
        0% { transform: translateX(0px); opacity: 0; }
        10% { opacity: 0.7; }
        90% { opacity: 0.7; }
        100% { transform: translateX(968px); opacity: 0; }
      }
      .scanner { animation: scanSweep 5.5s linear infinite; }
    </style>
  </defs>

  <rect x="1" y="1" width="1038" height="203" rx="16" fill="#070C18" stroke="#1E3A5F" stroke-width="1.5" />
  <g stroke="#34D399" stroke-width="1.6" fill="none" opacity="0.65">
    <path d="M10 24 V10 H24" /><path d="M1016 10 H1030 V24" />
    <path d="M10 181 V195 H24" /><path d="M1016 195 H1030 V181" />
  </g>

  <text x="30" y="36" class="mono" font-size="13" font-weight="700" fill="#34D399">📈 CONTRIBUTION VELOCITY WAVEFORM</text>

  <!-- Telemetry Badges -->
  <g transform="translate(612, 16)">
    <rect width="126" height="24" rx="6" fill="#0B1324" stroke="#1E3A5F" />
    <text x="63" y="16" text-anchor="middle" class="mono" font-size="10.5" font-weight="700" fill="#38BDF8">ACTIVE: ${escapeXml(activeText)}</text>
    <rect x="136" width="126" height="24" rx="6" fill="#0B1324" stroke="#312E81" />
    <text x="199" y="16" text-anchor="middle" class="mono" font-size="10.5" font-weight="700" fill="#A5B4FC">PEAK: ${escapeXml(peakText)}</text>
    <rect x="272" width="126" height="24" rx="6" fill="#0B1324" stroke="#065F46" />
    <text x="335" y="16" text-anchor="middle" class="mono" font-size="10.5" font-weight="700" fill="#34D399">YEAR: ${escapeXml(totalText)}</text>
  </g>

  <!-- Grid Lines -->
  <g stroke="#1E293B" stroke-width="1" stroke-dasharray="4 4">
    <line x1="${left}" y1="66" x2="${right}" y2="66" />
    <line x1="${left}" y1="112" x2="${right}" y2="112" />
    <line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" />
  </g>

  <!-- Area & Curve -->
  <polygon points="${areaPoints}" fill="url(#pulseFill)" />
  <polyline points="${polylinePoints}" fill="none" stroke="url(#pulseLine)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />

  <!-- Scanning vertical telemetry line -->
  <line class="scanner" x1="${left}" y1="62" x2="${left}" y2="${bottom}" stroke="#7DD3FC" stroke-width="1.5" />

  <text x="30" y="186" class="mono" font-size="10.5" fill="#64748B">${escapeXml(footer)}</text>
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
  fs.writeFileSync(path.join(ASSETS_DIR, "activity-pulse.svg"), renderActivityPulseSvg(data), "utf8");
  console.log(`Generated stats, langs & pulse SVGs for ${USERNAME} (live=${data.isLive})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
