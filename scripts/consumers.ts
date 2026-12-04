import type { components, paths } from "./api";
import { fixtures } from "./fixtures";

type DTO = components["schemas"];
type Detail =
  paths["/cats/{id}"]["get"]["responses"][200]["content"]["application/json"];

const config: DTO["Config"] = fixtures.config;
const page: DTO["CatPage"] = fixtures.page;

function card(cat: DTO["CatCard"]) {
  return [
    cat.id,
    cat.name,
    config.campuses.find((c) => c.id === cat.campusId)?.name,
    config.coatColors.find((c) => c.code === cat.coatColor)?.label,
    cat.coverId,
  ];
}

function miniDetail(cat: Detail) {
  return [...card(cat), cat.aliases, cat.photoIds, cat.marks, cat.bio];
}

function adminPreview(cat: DTO["AdminCat"]) {
  return {
    live: cat.published && miniDetail(cat.published),
    editing: cat.draft,
  };
}

page.items.map(card);
fixtures.details.map(miniDetail);
adminPreview(fixtures.draft);
adminPreview({
  id: fixtures.details[0].id,
  version: 3,
  status: "published",
  published: fixtures.details[0],
  draft: null,
});
// @ts-expect-error 后台草稿不能作为公开详情
miniDetail(fixtures.draft.draft);
