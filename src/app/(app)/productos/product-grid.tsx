import Link from "next/link";
import clsx from "clsx";
import { Thumbnail } from "@/components/media";
import { Badge, StockBadge } from "@/components/ui";
import { formatMoney, formatPercent } from "@/lib/format";
import { label } from "@/lib/labels";
import { productImageSrc } from "@/lib/product-images";
import type { ProductListItem } from "@/server/modules/products/service";
import { SalesPathMeter, type PathMap } from "./[id]/sales-path";
import { DuplicateIconButton } from "./duplicate-button";

/** Cuadrícula del listado (diseño §4.13): 2 columnas a 390 px y de 3 a 4 en escritorio. */
export function ProductGrid({ products, paths, canWrite }: { products: ProductListItem[]; paths: PathMap; canWrite: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4" aria-label="Productos">
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard product={product} path={paths.get(product.id) ?? []} canWrite={canWrite} />
        </li>
      ))}
    </ul>
  );
}

function ProductCard({ product, path, canWrite }: { product: ProductListItem; path: { label: string; done: boolean }[]; canWrite: boolean }) {
  const { economics, supplierCost } = product;
  const loss = economics.sellsAtLoss;
  return (
    <article
      className={clsx(
        "group surface relative flex h-full flex-col overflow-hidden transition-[box-shadow,border-color] duration-150",
        "hover:border-slate-300 hover:shadow-card-hover",
        // El foco del enlace estirado se muestra en el borde de la tarjeta.
        "has-[a:focus-visible]:border-brand-500 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-brand-600",
      )}
    >
      <div className="relative aspect-square border-b border-slate-200/80">
        <Thumbnail src={productImageSrc(product.primaryImage)} alt="" size="fill" />
        {canWrite ? (
          <DuplicateIconButton
            productId={product.id}
            name={product.name}
            variant="secondary"
            className="absolute top-2 right-2 z-10 sm:opacity-0 sm:transition-opacity sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
          />
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <h3 className="line-clamp-2 text-[13px]/5 font-medium text-slate-900 sm:text-sm/5">
          <Link
            href={`/productos/${product.id}`}
            className="rounded-sm group-hover:text-brand-700 after:absolute after:inset-0 focus-visible:outline-none"
          >
            {product.name}
          </Link>
        </h3>
        {product.category ? <p className="truncate text-xs/5 text-slate-500">{product.category.name}</p> : null}
        <p className="mt-1 text-base/6 font-semibold text-slate-900 tabular-nums">{formatMoney(product.price, product.currency)}</p>
        <p className={clsx("text-xs/5 tabular-nums", loss ? "text-red-700" : "text-slate-600")}>
          Margen {formatMoney(economics.unitMargin, product.currency)}
          {loss ? " (pérdida)" : <span className="whitespace-nowrap"> · {formatPercent(economics.marginRatio)}</span>}
        </p>
        <SalesPathMeter steps={path} className="mt-2 border-t border-slate-200/80 pt-2.5" />
        <div className="mt-auto flex flex-wrap gap-1 pt-2">
          <Badge dot tone={product.status === "ACTIVE" ? "green" : "gray"}>{label("productStatus", product.status)}</Badge>
          {product.sourcing ? <Badge>{label("productSourcing", product.sourcing)}</Badge> : null}
          <StockBadge alert={product.stockAlert} />
          {supplierCost.kind === "UNCHECKED" || supplierCost.kind === "STALE" ? (
            <Badge dot tone="yellow">{supplierCost.kind === "UNCHECKED" ? "Coste sin comprobar" : "Coste por revisar"}</Badge>
          ) : null}
        </div>
      </div>
    </article>
  );
}
