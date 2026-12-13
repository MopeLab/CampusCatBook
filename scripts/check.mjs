import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import openapiTS, { astToString } from "openapi-typescript";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const spec = read("docs/openapi.json");
const f = read("docs/examples.json");
const ajv = new Ajv({ strict: true });
addFormats(ajv);
const defs = JSON.parse(
  JSON.stringify(spec.components.schemas).replaceAll(
    "#/components/schemas/",
    "#/$defs/",
  ),
);
ajv.addSchema({ $defs: defs }, "dto");
function check(type, value, expected = true) {
  const validate = ajv.getSchema("dto#/$defs/" + type);
  assert.equal(
    validate(value),
    expected,
    type + " " + ajv.errorsText(validate.errors),
  );
}
check("Config", f.config);
const schoolInput =
  spec.paths["/admin/settings"].put.requestBody.content["application/json"]
    .example;
check("SchoolSettingsInput", schoolInput);
check("SchoolSettingsInput", { ...schoolInput, theme: "山茶" }, false);
check("SchoolSettingsInput", { ...schoolInput, primaryColor: "#fff" }, false);
check("SchoolSettingsInput", { ...schoolInput, version: 1 }, false);
check("CatPage", f.page);
check("AdminCat", f.draft);
check("Problem", f.problem);
assert.deepEqual(
  f.config.coatColors.map((c) => c.code),
  defs.CoatCode.enum,
);
assert.equal(f.details.length, 2);
assert.equal(f.page.items.length, 2);
assert.deepEqual(
  f.page.availableCoats.map(({ code }) => code),
  f.page.items.map(({ coatColor }) => coatColor),
);
const [a, b] = f.details;
assert.equal(a.name, b.name);
assert.notEqual(a.id, b.id);
assert.notEqual(a.campusId, b.campusId);
assert.equal(b.coatColor, "unknown");
assert(a.bio.length > 400 && a.aliases.length >= 2);
assert.equal(f.draft.draft.photoIds.length, 0);
const norm = (s) => s.normalize("NFKC").trim().toUpperCase();
for (const [i, d] of f.details.entries()) {
  check("CatDetail", d);
  assert.notEqual(d.id, f.draft.id);
  assert.equal(d.coverId, d.photoIds[0]);
  assert(f.config.campuses.some((c) => c.id === d.campusId));
  assert.equal(new Set(d.aliases.map(norm)).size, d.aliases.length);
  for (const [key, value] of Object.entries(f.page.items[i]))
    assert.equal(d[key], value);
}
for (const [q, n] of [
  ["团", 2],
  [" tuan_100% ", 1],
  ["%", 1],
  ["_", 1],
  ["米粒", 0],
]) {
  assert.equal(
    f.details.filter((c) =>
      [c.name, ...c.aliases].some((s) => norm(s).includes(norm(q))),
    ).length,
    n,
  );
}
const withoutCover = { ...f.page.items[0], coverId: null };
check("CatCard", withoutCover);
check(
  "Draft",
  { ...f.draft.draft, lifeStatus: "deceased", adoptable: true },
  false,
);
check("Draft", { ...f.draft.draft, lifeStatus: "adopted", adoptable: false });
check(
  "CatCard",
  { ...withoutCover, coverUrl: "https://example.test/cover.jpg" },
  false,
);
check("CatDetail", {
  ...a,
  coverId: null,
  photoIds: [],
});
check("CatDetail", { ...a, photoIds: [] }, false);
check("CatDetail", { ...a, coverId: null }, false);
check("CatDetail", { ...a, draft: f.draft.draft }, false);
check("CatCard", { ...f.page.items[0], coatColor: "missing" }, false);
check("AdminCat", { ...f.draft, status: "published" }, false);

const dir = mkdtempSync(join(tmpdir(), "campuscat-"));
try {
  writeFileSync(join(dir, "api.d.ts"), astToString(await openapiTS(spec)));
  writeFileSync(
    join(dir, "fixtures.ts"),
    `import type { components } from "./api";
type S = components["schemas"];
export const fixtures = ${JSON.stringify(f)} satisfies {
  config:S["Config"]; page:S["CatPage"]; details:S["CatDetail"][];
  draft:S["AdminCat"]; problem:S["Problem"];
};`,
  );
  copyFileSync("scripts/consumers.ts", join(dir, "consumers.ts"));
  execFileSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "--strict",
      "--noEmit",
      "--target",
      "es2022",
      "--moduleResolution",
      "node",
      join(dir, "consumers.ts"),
    ],
    { stdio: "inherit" },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("样例、反例和两端类型检查通过");
