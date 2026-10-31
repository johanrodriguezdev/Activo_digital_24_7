import { Badge } from "@/components/ui";
import { label } from "@/lib/labels";

const TONE = { DRAFT: "gray", PENDING_APPROVAL: "yellow", APPROVED: "blue", PUBLISHED: "green", ARCHIVED: "gray" } as const;

export function OfferStatusBadge({ status }: { status: keyof typeof TONE }) {
  return <Badge tone={TONE[status]}>{label("offerStatus", status)}</Badge>;
}
