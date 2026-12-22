import { z } from "zod";

import type { VoucherIssueReason, VoucherRemarkUnit, VoucherType } from "@/lib/wms/constants";
import { VOUCHER_ISSUE_REASONS, VOUCHER_REMARK_UNIT, VOUCHER_TYPE } from "@/lib/wms/constants";

const voucherTypeValues = Object.values(VOUCHER_TYPE) as [VoucherType, ...VoucherType[]];
const remarkUnitValues = Object.values(VOUCHER_REMARK_UNIT) as [VoucherRemarkUnit, ...VoucherRemarkUnit[]];

export const issueReasonValues = Object.keys(VOUCHER_ISSUE_REASONS) as [VoucherIssueReason, ...VoucherIssueReason[]];

export const voucherDocumentFormSchema = z.object({
  type: z.enum(voucherTypeValues),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  documentNumber: z.string().max(100),
  batchNote: z.string().max(200),
  issueReason: z.enum(issueReasonValues),
  lines: z.array(
    z.object({
      key: z.number(),
      itemId: z.string().nullable(),
      quantity: z.string(),
      remarkText: z.string().max(300),
      remarkUnit: z.union([z.enum(remarkUnitValues), z.literal("")]),
      note: z.string().max(300),
    }),
  ),
});

export type VoucherDocumentFormValues = z.infer<typeof voucherDocumentFormSchema>;
