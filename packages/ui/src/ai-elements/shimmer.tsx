"use client";

import { cn } from "../lib/utils";
import type { CSSProperties, ElementType } from "react";
import { memo } from "react";

export interface TextShimmerProps {
  children: string;
  as?: ElementType;
  className?: string;
  duration?: number;
  spread?: number;
}

const ShimmerComponent = ({
  children,
  as: Component = "p",
  className,
  duration = 1.6,
}: TextShimmerProps) => {
  return (
    <Component
      className={cn("sl-shimmer relative inline-block text-content-secondary", className)}
      style={
        duration !== 1.6
          ? ({ "--sl-shimmer-duration": `${duration}s` } as CSSProperties)
          : undefined
      }
    >
      {children}
    </Component>
  );
};

export const Shimmer = memo(ShimmerComponent);
