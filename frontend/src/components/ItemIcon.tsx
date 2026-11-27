interface ItemIconProps {
  src: string | null
  size?: number
}

export function ItemIcon({ src, size = 28 }: ItemIconProps) {
  return (
    <img
      className="itemIcon"
      src={src ?? undefined}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
    />
  )
}
