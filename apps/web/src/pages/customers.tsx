import type { MessageKey } from "@spark/i18n";
import { Alert, Dialog, EmptyState, Loading, PageHeader, TableScroll, TextField, useToast } from "@spark/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { errorMessage, useApp } from "../lib/context";
import { CustomerForm } from "./customer-form";

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function CustomersPage() {
  const { api, t } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const query = useDebounced(q.trim(), 250);
  const creating = params.get("new") === "1";
  const list = useQuery({
    queryKey: ["customers", query],
    queryFn: () => api.customers.list({ q: query || undefined, limit: 100 }),
  });
  const create = useMutation({
    mutationFn: api.customers.create,
    onSuccess: async (c) => {
      await queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.show(t.t("customers.created"));
      navigate(`/customers/${c.id}`);
    },
  });

  const closeNew = () => {
    params.delete("new");
    setParams(params, { replace: true });
  };

  return (
    <>
      <PageHeader
        title={t.t("customers.title")}
        action={
          <button
            type="button"
            className="sp-button sp-button--primary"
            onClick={() => setParams({ new: "1" })}
          >
            {t.t("customers.new")}
          </button>
        }
      />
      <div style={{ maxInlineSize: "28rem", marginBlockEnd: "var(--sp-space-5)" }}>
        <TextField
          label={t.t("customers.searchLabel")}
          placeholder={t.t("customers.searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          type="search"
        />
      </div>
      {list.isLoading ? <Loading label={t.t("common.loading")} /> : null}
      {list.error ? <Alert title={errorMessage(t, list.error)} /> : null}
      {list.data && list.data.items.length === 0 ? (
        <EmptyState title={query ? t.t("customers.emptySearch") : t.t("customers.empty")} />
      ) : null}
      {list.data && list.data.items.length > 0 ? (
        <TableScroll label={t.t("common.table", { name: t.t("customers.title") })}>
          <table className="sp-table">
            <thead>
              <tr>
                <th scope="col">{t.t("customers.field.name")}</th>
                <th scope="col">{t.t("customers.field.kind")}</th>
                <th scope="col">{t.t("customers.field.locality")}</th>
                <th scope="col">{t.t("customers.field.phone")}</th>
                <th scope="col">{t.t("projects.field.updated")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`/customers/${c.id}`}>{c.name}</Link>
                  </td>
                  <td>{t.t(`customers.kind.${c.kind}` as MessageKey)}</td>
                  <td>{c.locality}</td>
                  <td>
                    <bdi className="sp-num">{c.phone}</bdi>
                  </td>
                  <td>{t.date(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      <Dialog open={creating} title={t.t("customers.new")} onClose={closeNew}>
        <CustomerForm
          submitLabel={t.t("common.create")}
          onSubmit={async (input) => void (await create.mutateAsync(input))}
          onCancel={closeNew}
        />
      </Dialog>
    </>
  );
}
