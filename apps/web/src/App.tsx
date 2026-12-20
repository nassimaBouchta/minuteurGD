import { createBrowserRouter, Navigate } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AdminPage } from "./admin/AdminPage.tsx";

// /join/:code and /round/:code arrive with the phones (milestone 5). Any
// other address, "/" included, goes to /admin instead of an error page.
const router = createBrowserRouter([
  { path: "/admin", element: <AdminPage /> },
  { path: "*", element: <Navigate to="/admin" replace /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
