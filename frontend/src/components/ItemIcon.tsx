interface ItemIconProps {
  src: string
  size?: number
}

export function ItemIcon({ src, size = 28 }: ItemIconProps) {
  return (
    <img
      className="itemIcon"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
    />
  )
}
