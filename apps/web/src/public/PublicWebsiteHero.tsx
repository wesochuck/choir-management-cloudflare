import type { WebsiteButton, WebsiteHeroLayout, WebsiteImageCrop } from "@choir/contracts";
import type { ReactNode } from "react";
import { parseInlineMarkdown } from "./markdownParser";

export interface PublicWebsiteHeroProps {
  readonly position?: WebsiteImageCrop | undefined;
  readonly layout?: WebsiteHeroLayout | undefined;
  readonly textAlign?: "left" | "center" | "right" | undefined;
  readonly headline: string;
  readonly subtitle: string;
  readonly imageUrl: string | null;
  readonly imageAlt?: string | undefined;
  readonly organizationName: string;
  readonly buttons?: readonly WebsiteButton[] | undefined;
  readonly renderHeadline?: ((headline: string) => ReactNode) | undefined;
  readonly renderSubtitle?: ((subtitle: string) => ReactNode) | undefined;
  readonly renderPhoto?: ((defaultPhoto: ReactNode) => ReactNode) | undefined;
  readonly renderButtons?: ((buttons: readonly WebsiteButton[]) => ReactNode) | undefined;
  readonly renderButtonLink?: ((button: WebsiteButton) => ReactNode) | undefined;
}

function HeroButtons({
  buttons,
  renderButtons,
  renderButtonLink,
}: Pick<PublicWebsiteHeroProps, "buttons" | "renderButtons" | "renderButtonLink">) {
  const list = buttons ?? [];
  if (renderButtons) return <>{renderButtons(list)}</>;
  if (list.length === 0 || !renderButtonLink) return null;
  return (
    <div className="public-hero__actions">
      {list.map((button) => (
        <span key={button.id}>{renderButtonLink(button)}</span>
      ))}
    </div>
  );
}

function HeroTextBlock({
  headline,
  subtitle,
  textAlign,
  buttons,
  renderHeadline,
  renderSubtitle,
  renderButtons,
  renderButtonLink,
}: Pick<
  PublicWebsiteHeroProps,
  | "headline"
  | "subtitle"
  | "textAlign"
  | "buttons"
  | "renderHeadline"
  | "renderSubtitle"
  | "renderButtons"
  | "renderButtonLink"
>) {
  const heading = headline.trim();
  const description = subtitle.trim();
  const hasButtons = (buttons?.length ?? 0) > 0 || Boolean(renderButtons);
  if (!renderHeadline && !renderSubtitle && !heading && !description && !hasButtons) return null;
  return (
    <div className="public-hero__copy" data-text-align={textAlign}>
      {renderHeadline ? renderHeadline(headline) : heading ? <h1>{heading}</h1> : null}
      {renderSubtitle ? (
        renderSubtitle(subtitle)
      ) : description ? (
        <p>{parseInlineMarkdown(description)}</p>
      ) : null}
      <HeroButtons
        buttons={buttons}
        renderButtonLink={renderButtonLink}
        renderButtons={renderButtons}
      />
    </div>
  );
}

function HeroPhotoFigure({
  imageUrl,
  imageAlt,
  focalPosition,
  zoom,
}: {
  readonly imageUrl: string | null;
  readonly imageAlt: string;
  readonly focalPosition: string;
  readonly zoom: number;
}) {
  if (!imageUrl) return null;
  return (
    <figure className="public-hero__media">
      <img
        alt={imageAlt}
        src={imageUrl}
        style={{
          objectPosition: focalPosition,
          ...(zoom > 1
            ? { transform: `scale(${String(zoom)})`, transformOrigin: focalPosition }
            : {}),
        }}
      />
    </figure>
  );
}

function SplitHeroSection({
  layout,
  srHeading,
  textBlock,
  photo,
}: {
  readonly layout: "photo_above_text" | "photo_below_text" | "photo_beside_text";
  readonly srHeading: ReactNode;
  readonly textBlock: ReactNode;
  readonly photo: ReactNode;
}) {
  const layoutClass =
    layout === "photo_above_text"
      ? "public-hero--photo-above"
      : layout === "photo_below_text"
        ? "public-hero--photo-below"
        : "public-hero--photo-beside";
  return (
    <section className={`public-hero public-hero--split ${layoutClass}`}>
      {srHeading}
      <div className="public-hero__split-inner">
        {layout === "photo_below_text" ? (
          <>
            {textBlock}
            {photo}
          </>
        ) : (
          <>
            {photo}
            {textBlock}
          </>
        )}
      </div>
    </section>
  );
}

function OverlayHeroSection({
  imageUrl,
  zoom,
  focalPosition,
  hasCustomPhotoSlot,
  renderedPhoto,
  srHeading,
  textBlock,
}: {
  readonly imageUrl: string | null;
  readonly zoom: number;
  readonly focalPosition: string;
  readonly hasCustomPhotoSlot: boolean;
  readonly renderedPhoto: ReactNode;
  readonly srHeading: ReactNode;
  readonly textBlock: ReactNode;
}) {
  const useBackgroundImage = Boolean(imageUrl && zoom === 1 && !hasCustomPhotoSlot);
  const showBackdrop = hasCustomPhotoSlot || (Boolean(imageUrl) && !useBackgroundImage);
  const className = [
    "public-hero",
    imageUrl ? "public-hero--image" : "",
    imageUrl && !useBackgroundImage ? "public-hero--zoomed-image" : "",
    !imageUrl && hasCustomPhotoSlot ? "public-hero--editable-empty" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <section
      className={className}
      style={
        useBackgroundImage && imageUrl
          ? { backgroundImage: `url(${imageUrl})`, backgroundPosition: focalPosition }
          : undefined
      }
    >
      {showBackdrop ? (
        <div
          aria-hidden={hasCustomPhotoSlot ? undefined : true}
          className={`public-hero__backdrop${!imageUrl ? " public-hero__backdrop--empty" : ""}`}
        >
          {renderedPhoto}
        </div>
      ) : null}
      {srHeading}
      {textBlock}
    </section>
  );
}

export function PublicWebsiteHero(props: PublicWebsiteHeroProps) {
  const {
    position = { x: 50, y: 50 },
    layout = "text_over_photo",
    headline,
    imageUrl,
    imageAlt = "",
    organizationName,
    renderHeadline,
    renderPhoto,
  } = props;

  const zoom = position.zoom ?? 1;
  const focalPosition = `${String(position.x)}% ${String(position.y)}%`;
  const srHeading =
    !headline.trim() && !renderHeadline ? <h1 className="sr-only">{organizationName}</h1> : null;
  const textBlock = <HeroTextBlock {...props} />;
  const defaultPhoto = (
    <HeroPhotoFigure
      focalPosition={focalPosition}
      imageAlt={imageAlt}
      imageUrl={imageUrl}
      zoom={zoom}
    />
  );
  const renderedPhoto = renderPhoto ? renderPhoto(defaultPhoto) : defaultPhoto;

  if (layout === "text_only") {
    return (
      <section className="public-hero public-hero--text-only">
        {srHeading}
        {textBlock}
      </section>
    );
  }
  if (layout === "photo_only") {
    return (
      <section className="public-hero public-hero--photo-only">
        <h1 className="sr-only">{headline.trim() || organizationName}</h1>
        {renderedPhoto}
      </section>
    );
  }
  if (
    layout === "photo_above_text" ||
    layout === "photo_below_text" ||
    layout === "photo_beside_text"
  ) {
    return (
      <SplitHeroSection
        layout={layout}
        photo={renderedPhoto}
        srHeading={srHeading}
        textBlock={textBlock}
      />
    );
  }
  return (
    <OverlayHeroSection
      focalPosition={focalPosition}
      hasCustomPhotoSlot={Boolean(renderPhoto)}
      imageUrl={imageUrl}
      renderedPhoto={renderedPhoto}
      srHeading={srHeading}
      textBlock={textBlock}
      zoom={zoom}
    />
  );
}
