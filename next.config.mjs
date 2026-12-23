/** @type {import('next').NextConfig} */
const nextConfig = {
  reactCompiler: true,
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  serverExternalPackages: ["mongoose", "bcryptjs"],
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["warn", "error"] } : false,
  },
  async redirects() {
    return [
      {
        source: "/dashboard/stock/:path*",
        destination: "/dashboard/warehouse/stock/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/vouchers/:path*",
        destination: "/dashboard/warehouse/vouchers/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/production-orders/:path*",
        destination: "/dashboard/warehouse/production-orders/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/items/:path*",
        destination: "/dashboard/warehouse/items/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/boms/:path*",
        destination: "/dashboard/warehouse/boms/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/reports/:path*",
        destination: "/dashboard/warehouse/reports/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/admin/:path*",
        destination: "/dashboard/warehouse/admin/:path*",
        permanent: true,
      },
      {
        source: "/dashboard/account/:path*",
        destination: "/dashboard/warehouse/account/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
