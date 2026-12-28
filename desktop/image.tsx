import { createElement } from "react";

// All three shared marks are fixed-size local assets, served without a Next image optimizer.
export default function Image({ src, alt, width, height }: {
  src: string; alt: string; width: number; height: number; unoptimized?: boolean;
}) {
  return createElement("img", { src, alt, width, height });
}
