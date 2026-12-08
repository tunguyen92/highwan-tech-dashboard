"use client";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/i18n/provider";
import { VOUCHER_REMARK_UNIT, type VoucherRemarkUnit } from "@/lib/wms/constants";

export function VoucherRemarkInput({
  index,
  text,
  unit,
  onTextChange,
  onUnitChange,
}: {
  index: number;
  text: string;
  unit: VoucherRemarkUnit | "";
  onTextChange: (value: string) => void;
  onUnitChange: (value: VoucherRemarkUnit | "") => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label={`${t("Remark")} ${index + 1}`}
        maxLength={300}
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
      />
      <Select
        value={unit || "NONE"}
        onValueChange={(value) => {
          if (value === "NONE") onUnitChange("");
          else if (value === VOUCHER_REMARK_UNIT.BOX || value === VOUCHER_REMARK_UNIT.BAG) onUnitChange(value);
        }}
      >
        <SelectTrigger className="w-28 shrink-0" aria-label={`${t("Remark package")} ${index + 1}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="NONE">{t("No package")}</SelectItem>
            {Object.values(VOUCHER_REMARK_UNIT).map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
