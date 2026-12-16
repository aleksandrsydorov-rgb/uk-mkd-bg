import type { ImgHTMLAttributes } from 'react';

/** Browser shim: design pack must not depend on next/image. */
export default function Image({
  src,
  alt,
  className,
  fill,
  width,
  height,
  priority: _priority,
  sizes: _sizes,
  ...rest
}: ImgHTMLAttributes<HTMLImageElement> & {
  fill?: boolean;
  priority?: boolean;
  sizes?: string;
}) {
  const style = fill
    ? { position: 'absolute' as const, inset: 0, width: '100%', height: '100%', ...rest.style }
    : rest.style;
  return (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img
      src={typeof src === 'string' ? src : undefined}
      alt={alt ?? ''}
      className={className}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      style={style}
      {...rest}
    />
  );
}
