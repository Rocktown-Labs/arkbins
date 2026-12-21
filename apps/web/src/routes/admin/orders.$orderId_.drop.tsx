import { createFileRoute } from "@tanstack/react-router";

// The root account gate renders the API workspace for this URL.
export const Route = createFileRoute("/admin/orders/$orderId_/drop")({});
