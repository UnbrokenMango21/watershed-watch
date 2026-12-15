"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { IdentityReveal } from "@/components/brand/IdentityReveal";
import { DashboardLink } from "./DashboardLink";

const links = [
  { href: "/research", label: "Research" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/gallery", label: "Gallery" },
  { href: "/about", label: "About" },
  { href: "/get-the-app", label: "Field and Lab" },
] as const;

const REVEAL_KEY = "ww-reveal-played";

/** Site header. With `overlay`, it sits transparent over a full-bleed hero until the page scrolls. */
export function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [play, setPlay] = useState(false);

  useEffect(() => {
    // The real mark draws itself once per visit; reduced motion shows it settled (styles/reveal.css).
    try {
      if (!sessionStorage.getItem(REVEAL_KEY)) {
        sessionStorage.setItem(REVEAL_KEY, "1");
        setPlay(true);
        const done = window.setTimeout(() => setPlay(false), 2400);
        return () => window.clearTimeout(done);
      }
    } catch { /* storage unavailable: show the settled logo */ }
  }, []);

  useEffect(() => {
    if (!overlay) return;
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [overlay]);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.menuOpen = "true";
    menuRef.current?.querySelector<HTMLElement>("a")?.focus();
    const desktop = window.matchMedia("(min-width: 761px)");
    const close = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (event.key !== "Tab") return;
      // Keep focus inside the open menu and its toggle.
      const items = [toggleRef.current, ...Array.from(menuRef.current?.querySelectorAll<HTMLElement>("a") ?? [])].filter(Boolean) as HTMLElement[];
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (!event.shiftKey && index === items.length - 1) { event.preventDefault(); items[0]?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    desktop.addEventListener("change", close);
    return () => {
      delete root.dataset.menuOpen;
      document.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", close);
    };
  }, [open]);

  const current = (href: string) => (pathname === href ? "page" : undefined);

  return (
    <header className="ww-header" data-overlay={overlay && !scrolled && !open ? "true" : undefined}>
      <div className="ww-wrap ww-header-row">
        <Link href="/" className="ww-logo" aria-current={current("/")}>
          <span className="ww-visually-hidden">Watershed Watch home</span>
          <IdentityReveal layout="horizontal" play={play} dark={overlay && !scrolled && !open} />
        </Link>
        <nav className="ww-nav" aria-label="Main">
          {links.map((link) => <Link key={link.href} href={link.href} aria-current={current(link.href)}>{link.label}</Link>)}
          <DashboardLink className="ww-button" aria-current={current("/dashboard")}>Dashboard</DashboardLink>
        </nav>
        <button
          ref={toggleRef}
          type="button"
          className="ww-menu-toggle"
          aria-expanded={open}
          aria-controls="ww-menu"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>
      <div id="ww-menu" ref={menuRef} className="ww-menu" hidden={!open}>
        <nav aria-label="Main" className="ww-wrap">
          <DashboardLink className="ww-menu-primary">Explore the Dashboard</DashboardLink>
          <Link href="/" aria-current={current("/")}>Home</Link>
          {links.map((link) => <Link key={link.href} href={link.href} aria-current={current(link.href)}>{link.label}</Link>)}
        </nav>
      </div>
    </header>
  );
}
