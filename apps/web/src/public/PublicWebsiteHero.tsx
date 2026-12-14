export function PublicWebsiteHero({
  position = { x: 50, y: 50 },
  layout,
  join,
  preview,
  headline,
  subtitle,
  imageUrl,
  organizationName,
}: {
  readonly position?: { readonly x: number; readonly y: number } | undefined;
  readonly layout?: "overlay" | "photo-below" | undefined;
  readonly join?: boolean;
  readonly preview?: boolean;
  readonly headline: string;
  readonly subtitle: string;
  readonly imageUrl: string | null;
  readonly organizationName: string;
}) {
  const heading = headline.trim();
  const description = subtitle.trim();
  if (layout === "photo-below")
    return (
      <section className="public-section homepage-intro">
        <h1 className={heading ? undefined : "sr-only"}>{heading || organizationName}</h1>
        {description ? <p>{description}</p> : null}
        <HeroActions preview={preview} join={join} />
        {imageUrl ? <img src={imageUrl} alt="" /> : null}
      </section>
    );
  return (
    <section
      className={`public-hero ${imageUrl ? "public-hero--image" : ""}`}
      style={
        imageUrl
          ? {
              backgroundImage: `url(${imageUrl})`,
              backgroundPosition: `${String(position.x)}% ${String(position.y)}%`,
            }
          : undefined
      }
    >
      {heading ? null : <h1 className="sr-only">{organizationName}</h1>}
      {heading || description ? (
        <div>
          {heading ? <h1>{heading}</h1> : null}
          {description ? <p>{description}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function HeroActions({
  preview,
  join,
}: {
  readonly preview: boolean | undefined;
  readonly join: boolean | undefined;
}) {
  return (
    <div className="homepage-actions">
      {preview ? (
        <span className="button button--primary">See performances</span>
      ) : (
        <a className="button button--primary" href="/performances">
          See performances
        </a>
      )}
      {join &&
        (preview ? (
          <span className="button button--secondary">Sing with us</span>
        ) : (
          <a className="button button--secondary" href="/auditions">
            Sing with us
          </a>
        ))}
    </div>
  );
}
