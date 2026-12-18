import { execFileSync } from "node:child_process";

const sections = [
  ["✨ 新增功能", ["feat"]],
  ["🐛 问题修复", ["fix"]],
  ["⚡ 性能优化", ["perf"]],
  ["♻️ 重构", ["refactor"]],
  ["📝 文档更新", ["docs"]],
  ["🎨 样式调整", ["style"]],
  ["🔧 工程维护", ["ci", "build", "chore", "test"]],
  ["📦 其他变更", []],
];

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

const { RELEASE_TAG: tag, GITHUB_REPOSITORY, GITHUB_SERVER_URL } = process.env;
const repository = `${GITHUB_SERVER_URL ?? "https://github.com"}/${GITHUB_REPOSITORY ?? "MopeLab/CampusCatBook"}`;
if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("请指定 RELEASE_TAG");
if (git("rev-parse", "--is-shallow-repository") === "true")
  throw new Error("生成发布说明需要完整的 Git 历史");

// 沿 main 的第一父提交查找上一次发版，跳过当前标签和未发版的合并。
const previous = git(
  "log",
  tag,
  "--first-parent",
  "--skip=1",
  "--decorate=short",
  "--decorate-refs=refs/tags/v*",
  "--format=%D",
).match(/tag: (v\d+\.\d+\.\d+)(?=,|$)/m)?.[1];
const range = previous ? `${previous}..${tag}` : tag;
const entries = new Map();
for (const line of git(
  "log",
  "--reverse",
  "--no-merges",
  "--format=%H %s",
  range,
).split("\n")) {
  if (!line) continue;
  const [hash, ...words] = line.split(" ");
  const subject = words.join(" ");
  const match = /^(\w+)(?:\([^)]+\))?!?:\s*(.+)$/.exec(subject);
  const type = match?.[1].toLowerCase();
  if (type === "version") continue;
  const section =
    sections.find(([, types]) => types.includes(type)) ?? sections.at(-1);
  const title = section[1].length ? match[2] : subject;
  if (!entries.has(section)) entries.set(section, []);
  entries
    .get(section)
    .push(`- ${title} ([${hash.slice(0, 7)}](${repository}/commit/${hash}))`);
}

for (const section of sections) {
  if (entries.has(section))
    console.log(`## ${section[0]}\n\n${entries.get(section).join("\n")}\n`);
}
if (!entries.size) console.log("本次仅更新版本号。\n");
const path = previous ? `compare/${previous}...${tag}` : `commits/${tag}`;
console.log(`[完整变更记录](${repository}/${path})`);
