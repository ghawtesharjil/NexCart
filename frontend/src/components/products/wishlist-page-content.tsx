"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { useWishlist } from "@/components/products/wishlist-provider";
import { ProductCard } from "@/components/products/product-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import {
  getProductApiErrorMessage,
  getProductsByIds,
} from "@/lib/api/products";
import { getWishlistApiErrorMessage } from "@/lib/api/wishlists";
import type { ProductResponse } from "@/types/product";
import type { WishlistDetail, WishlistItem } from "@/types/wishlist";

const PAGE_SIZE = 24;

type CatalogState =
  | { key: string; status: "idle" | "loading" }
  | { key: string; status: "loaded"; products: ProductResponse[] }
  | { key: string; status: "error"; message: string };

type DetailState =
  | { key: string; status: "idle" | "loading" }
  | { key: string; status: "loaded"; wishlist: WishlistDetail }
  | { key: string; status: "error"; message: string };

function WishlistEntry({
  item,
  lists,
  sourceWishlistId,
  disabled,
  onRemove,
  onMove,
  onCopy,
}: {
  item: WishlistItem;
  lists: ReturnType<typeof useWishlist>["lists"];
  sourceWishlistId: number;
  disabled: boolean;
  onRemove: (productId: number) => void;
  onMove: (productId: number, targetWishlistId: number) => void;
  onCopy: (productId: number, targetWishlistId: number) => void;
}) {
  const [targetId, setTargetId] = useState("");
  const targets = lists.filter((list) => list.id !== sourceWishlistId);

  if (!item.product || !item.is_available) {
    return (
      <li>
        <Card className="flex h-full flex-col justify-between gap-5 rounded-2xl p-5">
          <div>
            <p className="text-sm font-semibold text-foreground">
              Listing unavailable
            </p>
            <p className="mt-2 text-sm leading-6 text-muted">
              This saved listing is no longer publicly available. Product
              details are hidden.
            </p>
          </div>
          <Button
            className="w-full"
            disabled={disabled}
            onClick={() => onRemove(item.product_id)}
            variant="outline"
          >
            Remove saved item
          </Button>
        </Card>
      </li>
    );
  }

  return (
    <li className="flex min-w-0 flex-col gap-2">
      <ProductCard product={item.product} />
      <div className="grid gap-2 rounded-xl border border-border bg-surface p-3">
        {targets.length > 0 ? (
          <div className="grid gap-2">
            <label
              className="text-xs font-semibold text-muted"
              htmlFor={`move-${sourceWishlistId}-${item.product_id}`}
            >
              Move to another list
            </label>
            <select
              className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              disabled={disabled}
              id={`move-${sourceWishlistId}-${item.product_id}`}
              onChange={(event) => setTargetId(event.target.value)}
              value={targetId}
            >
              <option value="">Choose a wishlist</option>
              {targets.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
            <Button
              disabled={disabled || !targetId}
              onClick={() => onMove(item.product_id, Number(targetId))}
              variant="secondary"
            >
              Move item
            </Button>
            <Button
              disabled={disabled || !targetId}
              onClick={() => onCopy(item.product_id, Number(targetId))}
              variant="outline"
            >
              Save a copy
            </Button>
          </div>
        ) : null}
        <Button
          disabled={disabled}
          onClick={() => onRemove(item.product_id)}
          variant="outline"
        >
          Remove from this list
        </Button>
      </div>
    </li>
  );
}

export function WishlistPageContent() {
  const auth = useAuth();
  const router = useRouter();
  const wishlist = useWishlist();
  const {
    accountMismatch,
    addProduct,
    clearGuestItems,
    createList,
    deleteList,
    dismissUnavailable,
    error: wishlistError,
    lists,
    loadList,
    moveProduct,
    productIds,
    refresh,
    removeProduct,
    renameList,
    retryGuestSync,
    status,
    syncMessage,
    syncStatus,
  } = wishlist;
  const [catalog, setCatalog] = useState<CatalogState>({
    key: "",
    status: "idle",
  });
  const [catalogReload, setCatalogReload] = useState(0);
  const [detail, setDetail] = useState<DetailState>({
    key: "",
    status: "idle",
  });
  const [detailReload, setDetailReload] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [listName, setListName] = useState("");
  const [renameDraft, setRenameDraft] = useState<{
    wishlistId: number;
    name: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (
      auth.status !== "authenticated" ||
      !auth.user ||
      auth.user.role === "customer"
    ) {
      return;
    }

    router.replace(
      auth.user.role === "vendor"
        ? "/vendor"
        : auth.user.role === "admin"
          ? "/admin"
          : "/",
    );
  }, [auth.status, auth.user, router]);

  const selectedList = useMemo(() => {
    if (status !== "ready") {
      return null;
    }
    return (
      lists.find((list) => list.id === selectedId) ??
      lists.find((list) => list.is_default) ??
      lists[0] ??
      null
    );
  }, [lists, selectedId, status]);
  const renameCurrentName =
    selectedList && renameDraft?.wishlistId === selectedList.id
      ? renameDraft.name
      : selectedList?.name ?? "";
  const catalogKey = productIds.join(",");
  const localProducts = useMemo(
    () =>
      new Map(
        catalog.status === "loaded" && catalog.key === catalogKey
          ? catalog.products.map((product) => [product.id, product])
          : [],
      ),
    [catalog, catalogKey],
  );
  const currentCatalog: CatalogState =
    catalog.key === catalogKey
      ? catalog
      : {
          key: catalogKey,
          status: productIds.length > 0 ? "loading" : "idle",
        };
  const localSavedProducts =
    status === "guest"
      ? productIds
          .map((id) => localProducts.get(id))
          .filter((product): product is ProductResponse => product !== undefined)
      : [];
  const unavailableLocalCount = Math.max(
    0,
    productIds.length - localSavedProducts.length,
  );
  const detailRequestKey = selectedList
    ? `${selectedList.id}:${page}:${selectedList.product_ids.join(",")}:${detailReload}`
    : "";
  const currentDetail: DetailState =
    detail.key === detailRequestKey
      ? detail
      : {
          key: detailRequestKey,
          status: selectedList ? "loading" : "idle",
        };

  useEffect(() => {
    if (status !== "guest" || catalogKey.length === 0) {
      return;
    }

    const controller = new AbortController();
    void getProductsByIds(productIds, controller.signal)
      .then((products) =>
        setCatalog({ key: catalogKey, status: "loaded", products }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setCatalog({
            key: catalogKey,
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [catalogKey, catalogReload, productIds, status]);

  useEffect(() => {
    if (status !== "ready" || !selectedList || !detailRequestKey) {
      return;
    }

    const controller = new AbortController();
    void loadList(selectedList.id, page, PAGE_SIZE, controller.signal)
      .then((response) =>
        setDetail({
          key: detailRequestKey,
          status: "loaded",
          wishlist: response,
        }),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setDetail({
            key: detailRequestKey,
            status: "error",
            message: getWishlistApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [detailRequestKey, loadList, page, selectedList, status]);

  const runAction = useCallback(
    async (
      action: () => Promise<{ ok: true; saved?: boolean } | { ok: false; message: string }>,
      successMessage: string,
    ) => {
      setBusy(true);
      setNotice("");
      try {
        const result = await action();
        if (result.ok) {
          setNotice(successMessage);
        } else {
          setNotice(result.message);
        }
      } catch (error) {
        setNotice(getWishlistApiErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  function handleRemove(productId: number) {
    if (!selectedList) {
      return;
    }
    void runAction(
      () => removeProduct(selectedList.id, productId),
      "Product removed from this wishlist.",
    );
  }

  function handleMove(productId: number, targetWishlistId: number) {
    if (!selectedList) {
      return;
    }
    void runAction(
      () => moveProduct(selectedList.id, productId, targetWishlistId),
      "Product moved to the selected wishlist.",
    );
  }

  function handleCopy(productId: number, targetWishlistId: number) {
    void runAction(
      () => addProduct(targetWishlistId, productId),
      "Product saved to the selected wishlist.",
    );
  }

  async function handleCreateList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = listName.trim();
    if (!name) {
      return;
    }
    setBusy(true);
    setNotice("");
    const result = await createList(name);
    if (result.ok) {
      setListName("");
      setNotice("Wishlist created.");
    } else {
      setNotice(result.message);
    }
    setBusy(false);
  }

  async function handleRenameList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name =
      selectedList && renameDraft?.wishlistId === selectedList.id
        ? renameDraft.name
        : selectedList?.name ?? "";
    if (!selectedList || !name.trim()) {
      return;
    }
    setBusy(true);
    setNotice("");
    const result = await renameList(selectedList.id, name.trim());
    setNotice(result.ok ? "Wishlist renamed." : result.message);
    setBusy(false);
  }

  async function handleDeleteList() {
    if (!selectedList) {
      return;
    }
    setBusy(true);
    setNotice("");
    const result = await deleteList(selectedList.id);
    setNotice(result.ok ? "Wishlist deleted." : result.message);
    if (result.ok) {
      setSelectedId(null);
      setPage(1);
    }
    setConfirmDelete(false);
    setBusy(false);
  }

  function handleClearGuestItems() {
    const result = clearGuestItems();
    setNotice(
      result.ok
        ? "Device-only saved items cleared."
        : result.message,
    );
  }

  let content;
  if (status === "loading") {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Loading your wishlist..." />
      </div>
    );
  } else if (status === "error") {
    content = (
      <div className="grid gap-4">
        <ErrorState
          title="Wishlist could not be loaded"
          message={
            wishlistError ??
            auth.sessionMessage ??
            "The wishlist service is unavailable."
          }
        />
        <Button className="justify-self-start" onClick={refresh} variant="outline">
          Retry
        </Button>
      </div>
    );
  } else if (status === "unsupported-account") {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Opening your account workspace..." />
      </div>
    );
  } else if (status === "guest") {
    if (productIds.length === 0) {
      content = (
        <EmptyState
          title="No saved items yet"
          description="Use the heart on a product to save it to this device's wishlist."
        />
      );
    } else if (currentCatalog.status === "error") {
      content = (
        <div className="grid gap-4">
          <ErrorState
            title="Saved products could not be loaded"
            message={currentCatalog.message}
          />
          <Button
            className="justify-self-start"
            onClick={() => {
              setCatalog({ key: catalogKey, status: "loading" });
              setCatalogReload((version) => version + 1);
            }}
            variant="outline"
          >
            Retry
          </Button>
        </div>
      );
    } else if (currentCatalog.status !== "loaded") {
      content = (
        <div className="flex min-h-56 items-center justify-center">
          <LoadingIndicator label="Loading saved products..." />
        </div>
      );
    } else if (localSavedProducts.length === 0) {
      content = (
        <EmptyState
          title="Saved products are no longer available"
          description="These product listings are no longer in the live catalog. You can clear the saved IDs from this device."
        />
      );
    } else {
      content = (
        <div className="grid gap-4">
          {unavailableLocalCount > 0 ? (
            <p role="status" className="text-sm text-muted">
              {unavailableLocalCount} saved{" "}
              {unavailableLocalCount === 1 ? "product is" : "products are"} no
              longer available in the catalog.
            </p>
          ) : null}
          <ul
            aria-label="Products saved on this device"
            className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4"
          >
            {localSavedProducts.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </div>
      );
    }
  } else if (status === "ready" && lists.length === 0) {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Setting up your account wishlist..." />
      </div>
    );
  } else if (currentDetail.status === "error") {
    content = (
      <div className="grid gap-4">
        <ErrorState
          title="Wishlist products could not be loaded"
          message={currentDetail.message}
        />
        <Button
          className="justify-self-start"
          onClick={() => setDetailReload((version) => version + 1)}
          variant="outline"
        >
          Retry
        </Button>
      </div>
    );
  } else if (currentDetail.status !== "loaded") {
    content = (
      <div className="flex min-h-56 items-center justify-center">
        <LoadingIndicator label="Loading wishlist products..." />
      </div>
    );
  } else if (currentDetail.wishlist.items.length === 0) {
    content = (
      <EmptyState
        title="This wishlist is empty"
        description="Save products with the heart button, or browse the catalog to find something new."
      />
    );
  } else {
    content = (
      <div className="grid gap-5">
        <ul
          aria-label={`${selectedList?.name ?? "Wishlist"} products`}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4"
        >
          {currentDetail.wishlist.items.map((item) => (
            <WishlistEntry
              item={item}
              key={item.product_id}
              lists={lists}
              disabled={busy || syncStatus === "syncing"}
              onCopy={handleCopy}
              onMove={handleMove}
              onRemove={handleRemove}
              sourceWishlistId={currentDetail.wishlist.id}
            />
          ))}
        </ul>
        {currentDetail.wishlist.total_pages > 1 ? (
          <nav
            aria-label="Wishlist pagination"
            className="flex items-center justify-center gap-4"
          >
            <Button
              disabled={currentDetail.wishlist.page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              variant="outline"
            >
              Previous
            </Button>
            <p aria-live="polite" className="text-sm text-muted">
              Page {currentDetail.wishlist.page} of {currentDetail.wishlist.total_pages}
            </p>
            <Button
              disabled={currentDetail.wishlist.page >= currentDetail.wishlist.total_pages}
              onClick={() =>
                setPage((current) =>
                  Math.min(currentDetail.wishlist.total_pages, current + 1),
                )
              }
              variant="outline"
            >
              Next
            </Button>
          </nav>
        ) : null}
      </div>
    );
  }

  return (
    <main className="flex-1 py-10 sm:py-14">
      <Container>
        <div className="mb-8 flex flex-col gap-4 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.15em] text-brand">
              {status === "ready" ? "Synced to your account" : "This device"}
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Saved items
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted sm:text-base">
              {status === "ready"
                ? "Your wishlists are connected to your customer account and available across signed-in sessions."
                : "Signed-out saved products stay in this browser. Sign in with a customer account to sync them and create multiple wishlists."}
            </p>
          </div>
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            href="/products"
          >
            Browse products
          </Link>
        </div>

        {syncMessage ? (
          <div className="mb-6 grid gap-3 rounded-2xl border border-border bg-soft/50 p-4 sm:flex sm:items-center sm:justify-between">
            <p
              aria-live={syncStatus === "error" ? undefined : "polite"}
              className="text-sm text-foreground"
              role={syncStatus === "error" ? "alert" : "status"}
            >
              {syncMessage}
            </p>
            <div className="flex flex-wrap gap-2">
              {syncStatus === "error" && !accountMismatch ? (
                <Button
                  onClick={retryGuestSync}
                  variant="outline"
                >
                  Retry sync
                </Button>
              ) : null}
              {syncStatus === "unavailable" ? (
                <Button onClick={() => {
                  const result = dismissUnavailable();
                  setNotice(
                    result.ok
                      ? "Unavailable device-only items removed."
                      : result.message,
                  );
                }} variant="outline">
                  Remove unavailable items
                </Button>
              ) : null}
              {accountMismatch ? (
                <Button onClick={handleClearGuestItems} variant="outline">
                  Clear device-only items
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {status === "ready" ? (
          <section
            aria-label="Manage wishlists"
            className="mb-6 grid gap-4 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-2 sm:p-5"
          >
            <div className="grid gap-4">
              <label className="grid gap-2 text-sm font-medium text-foreground">
                Choose wishlist
                <select
                  className="min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                  disabled={busy || syncStatus === "syncing"}
                  onChange={(event) => {
                    setSelectedId(Number(event.target.value));
                    setPage(1);
                    setNotice("");
                  }}
                  value={selectedList?.id ?? ""}
                >
                  {lists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.name} ({list.item_count})
                    </option>
                  ))}
                </select>
              </label>
              {selectedList && !selectedList.is_default ? (
                <form
                  className="grid gap-3"
                  onSubmit={(event) => void handleRenameList(event)}
                >
                  <Input
                    label="Rename selected wishlist"
                    disabled={busy || syncStatus === "syncing"}
                    maxLength={80}
                    onChange={(event) =>
                      selectedList &&
                      setRenameDraft({
                        wishlistId: selectedList.id,
                        name: event.target.value,
                      })
                    }
                    value={renameCurrentName}
                  />
                  <Button
                    disabled={
                      busy ||
                      syncStatus === "syncing" ||
                      !renameCurrentName.trim()
                    }
                    type="submit"
                  >
                    Save name
                  </Button>
                </form>
              ) : null}
              {selectedList && !selectedList.is_default ? (
                confirmDelete ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={busy || syncStatus === "syncing"}
                      onClick={() => void handleDeleteList()}
                    >
                      Confirm delete
                    </Button>
                    <Button
                      disabled={busy || syncStatus === "syncing"}
                      onClick={() => setConfirmDelete(false)}
                      variant="outline"
                    >
                      Keep wishlist
                    </Button>
                  </div>
                ) : (
                  <Button
                    disabled={busy || syncStatus === "syncing"}
                    onClick={() => setConfirmDelete(true)}
                    variant="outline"
                  >
                    Delete selected wishlist
                  </Button>
                )
              ) : null}
            </div>
            <form
              className="grid content-start gap-3"
              onSubmit={(event) => void handleCreateList(event)}
            >
              <Input
                label="Create a wishlist"
                disabled={busy || syncStatus === "syncing"}
                maxLength={80}
                onChange={(event) => setListName(event.target.value)}
                placeholder="For example, Birthday ideas"
                value={listName}
              />
              <Button
                disabled={
                  busy || syncStatus === "syncing" || !listName.trim()
                }
                type="submit"
              >
                Create wishlist
              </Button>
              <p className="text-xs leading-5 text-muted">
                You can create up to 20 private wishlists.
              </p>
            </form>
          </section>
        ) : null}

        {notice ? (
          <p
            aria-live={notice.includes("could") || notice.includes("failed") ? undefined : "polite"}
            className="mb-5 text-sm text-muted"
            role={notice.includes("could") || notice.includes("failed") ? "alert" : "status"}
          >
            {notice}
          </p>
        ) : null}

        {status === "guest" && productIds.length > 0 ? (
          <div className="mb-5">
            <Button onClick={handleClearGuestItems} variant="outline">
              Clear device-only wishlist
            </Button>
          </div>
        ) : null}

        {content}
      </Container>
    </main>
  );
}
