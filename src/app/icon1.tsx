import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";

const iconSizes = [16, 32, 48, 128, 192, 512] as const;

export function generateImageMetadata() {
  return iconSizes.map((size) => ({
    id: String(size),
    size: { width: size, height: size },
    contentType: "image/png",
  }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const size = await id;
  if (!iconSizes.some((iconSize) => String(iconSize) === size)) {
    throw new Error(`Unsupported icon size: ${size}`);
  }

  const icon = await readFile(
    join(process.cwd(), "public", "images", "highwantech-icon", `highwantech-icon-${size}.png`),
  );
  return new Response(new Uint8Array(icon), { headers: { "Content-Type": "image/png" } });
}
