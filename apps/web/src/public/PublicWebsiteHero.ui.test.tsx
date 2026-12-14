import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PublicWebsiteHero } from "./PublicWebsiteHero";

it.each(["", " \n "])(
  "omits the overlay for empty hero text while retaining the image",
  (blank) => {
    const { container } = render(
      <PublicWebsiteHero
        headline={blank}
        subtitle={blank}
        imageUrl="/hero.png"
        organizationName="Our Choir"
      />,
    );
    expect(container.querySelector(".public-hero")).toHaveStyle({
      backgroundImage: 'url("/hero.png")',
    });
    expect(container.querySelector(".public-hero > div")).toBeNull();
    expect(screen.getByRole("heading", { name: "Our Choir" })).toHaveClass("sr-only");
  },
);
it.each([
  { headline: "Our Concert", subtitle: "" },
  { headline: "", subtitle: "Music for all" },
  { headline: "Our Concert", subtitle: "Music for all" },
])("keeps an overlay when either text field has content", ({ headline, subtitle }) => {
  const { container } = render(
    <PublicWebsiteHero
      headline={headline}
      subtitle={subtitle}
      imageUrl="/hero.png"
      organizationName="Our Choir"
    />,
  );
  expect(container.querySelector(".public-hero > div")).not.toBeNull();
  if (headline) expect(screen.getByRole("heading", { name: headline })).toBeVisible();
  if (subtitle) expect(screen.getByText(subtitle)).toBeVisible();
  expect(container.querySelectorAll("h1")).toHaveLength(1);
});

it("keeps a full image after the headline and gates the join link", () => {
  const props = {
    headline: "Sing",
    organizationName: "Test",
    subtitle: "Welcome",
    imageUrl: "/panorama.jpg",
    layout: "photo-below",
  } as const;
  const { container, rerender } = render(<PublicWebsiteHero {...props} />);
  expect(screen.getByRole("link", { name: "See performances" })).toHaveAttribute(
    "href",
    "/performances",
  );
  expect(screen.queryByText("Sing with us")).toBeNull();
  expect(container.querySelector("section > img:last-child")).toHaveAttribute(
    "src",
    "/panorama.jpg",
  );
  rerender(<PublicWebsiteHero {...props} join />);
  expect(screen.getByRole("link", { name: "Sing with us" })).toHaveAttribute("href", "/auditions");
  rerender(<PublicWebsiteHero {...props} join preview />);
  expect(screen.queryByRole("link")).toBeNull();
});
