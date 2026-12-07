"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { Search } from "lucide-react";

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { useT } from "@/lib/i18n/provider";

type SearchBoxProps = {
  value: string;
  onSearch: (value: string) => void;
  placeholder: string;
  className?: string;
};

export function SearchBox({ value, onSearch, placeholder, className }: SearchBoxProps) {
  const t = useT();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <form
      className={cn("w-full md:w-auto", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const nextValue = draft.trim();
        setDraft(nextValue);
        onSearch(nextValue);
      }}
    >
      <InputGroup className="h-7">
        <InputGroupInput
          className="h-7"
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton type="submit" variant="secondary" size="xs" aria-label={t("Search")}>
            <Search data-icon="inline-start" />
            {t("Search")}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
