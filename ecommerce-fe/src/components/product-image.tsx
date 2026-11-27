import { Image as ImageIcon } from "lucide-react"
import { cn } from "@/lib/utils"

interface ProductImageProps {
  label: string
  className?: string
}

export function ProductImage({ label, className }: ProductImageProps) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "flex h-full w-full items-center justify-center bg-muted text-muted-foreground/50",
        className
      )}
    >
      <ImageIcon
        className="h-1/3 w-1/3 max-h-12 max-w-12 min-h-5 min-w-5"
        aria-hidden="true"
      />
    </div>
  )
}
