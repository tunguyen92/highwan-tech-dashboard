"use client";

import * as React from "react";

import { format, parseISO } from "date-fns";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/i18n/provider";

interface CalendarDatePickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  type?: "date" | "month";
  min?: string;
  max?: string;
  disabled?: boolean;
  clearable?: boolean;
}

export function CalendarDatePicker({
  id,
  value,
  onChange,
  type = "date",
  min,
  max,
  disabled = false,
  clearable = false,
}: CalendarDatePickerProps) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const date = parseDateValue(value, type);
  const minDate = min ? parseDateValue(min, type) : undefined;
  const maxDate = max ? parseDateValue(max, type) : undefined;
  const disabledDates = [...(minDate ? [{ before: minDate }] : []), ...(maxDate ? [{ after: maxDate }] : [])];
  const [displayYear, setDisplayYear] = React.useState(
    () => date?.getFullYear() ?? maxDate?.getFullYear() ?? new Date().getFullYear(),
  );

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) setDisplayYear(date?.getFullYear() ?? maxDate?.getFullYear() ?? new Date().getFullYear());
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="outline"
          disabled={disabled}
          data-empty={!date}
          className="data-[empty=true]:text-muted-foreground w-full justify-between text-left font-normal"
        >
          {date ? format(date, type === "month" ? "MM/yyyy" : "dd/MM/yyyy") : <span>{t("Pick a date")}</span>}
          <CalendarIcon className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        {type === "month" ? (
          <div className="w-64 p-3">
            <div className="mb-3 flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Previous")}
                disabled={minDate ? displayYear <= minDate.getFullYear() : false}
                onClick={() => setDisplayYear((year) => year - 1)}
              >
                <ChevronLeftIcon />
              </Button>
              <span className="text-sm font-medium">{displayYear}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Next")}
                disabled={maxDate ? displayYear >= maxDate.getFullYear() : false}
                onClick={() => setDisplayYear((year) => year + 1)}
              >
                <ChevronRightIcon />
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: 12 }, (_, index) => {
                const month = String(index + 1).padStart(2, "0");
                const period = `${displayYear}-${month}`;
                const isDisabled = (min ? period < min.slice(0, 7) : false) || (max ? period > max.slice(0, 7) : false);

                return (
                  <Button
                    key={month}
                    type="button"
                    variant={value === period ? "default" : "outline"}
                    disabled={isDisabled}
                    aria-label={`${month}/${displayYear}`}
                    onClick={() => {
                      onChange(period);
                      setOpen(false);
                    }}
                  >
                    {month}
                  </Button>
                );
              })}
            </div>
          </div>
        ) : (
          <Calendar
            mode="single"
            selected={date}
            onSelect={(selectedDate) => {
              if (!selectedDate) return;

              onChange(format(selectedDate, "yyyy-MM-dd"));
              setOpen(false);
            }}
            defaultMonth={date}
            disabled={disabledDates}
          />
        )}
        {clearable && date ? (
          <div className="flex justify-end border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              Clear
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function parseDateValue(value: string, type: "date" | "month") {
  const date = parseISO(type === "month" ? `${value}-01` : value);

  return Number.isNaN(date.getTime()) ? undefined : date;
}
