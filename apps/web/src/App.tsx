import { createBrowserRouter, Navigate } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AdminPage } from "./admin/AdminPage.tsx";

// /join/:code and /round/:code arrive with the phones (milestone 5).
const router = createBrowserRouter([
  { path: "/", element: <Navigate to="/admin" replace /> },
  { path: "/admin", element: <AdminPage /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
