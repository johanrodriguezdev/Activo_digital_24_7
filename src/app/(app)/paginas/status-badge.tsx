import { Badge } from "@/components/ui";
import { label } from "@/lib/labels";

const TONE = { DRAFT: "gray", PENDING_APPROVAL: "yellow", PUBLISHED: "green", ARCHIVED: "gray" } as const;

export function SalesPageStatusBadge({ status }: { status: keyof typeof TONE }) {
  return <Badge tone={TONE[status]}>{label("salesPageStatus", status)}</Badge>;
}
