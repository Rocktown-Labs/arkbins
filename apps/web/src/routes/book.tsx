import { Outlet, createFileRoute } from "@tanstack/react-router";

const BookLayout = () => <Outlet />;

export const Route = createFileRoute("/book")({
  component: BookLayout,
});
