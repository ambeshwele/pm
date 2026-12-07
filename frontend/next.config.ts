import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
};

// In `npm run dev`, send API calls to the backend container. Static export does not use rewrites.
if (process.env.NODE_ENV === "development") {
  nextConfig.rewrites = async () => [
    { source: "/api/:path*", destination: "http://localhost:8080/api/:path*" },
  ];
}

export default nextConfig;
