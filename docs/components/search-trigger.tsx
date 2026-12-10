"use client";

import { Search } from "lucide-react";
import { useSearchContext } from "fumadocs-ui/contexts/search";

export function SearchTrigger() {
  const { setOpenSearch } = useSearchContext();

  return (
    <button
      className="search-trigger"
      type="button"
      onClick={() => setOpenSearch(true)}
      aria-label="搜索文档"
    >
      <Search aria-hidden="true" size={16} />
      <span>搜索文档</span>
    </button>
  );
}
