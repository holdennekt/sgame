import { getPack } from "@/app/server-fetch";
import ErrorPage from "@/app/error";
import Navbar from "@/components/Navbar";
import { notFound } from "next/navigation";
import PackEditor from "../PackEditor";
import {
  convertHiddenPackToFormData,
  convertPackToFormData,
  isHiddenPack,
} from "@/types/pack";
import Link from "next/link";
import { FiArrowLeft, FiLock } from "react-icons/fi";
import { HttpError } from "@/types/error";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: { id: string } }) {
  const result = await getPack(params.id).catch((e: unknown): HttpError => {
    if (e instanceof HttpError) return e;
    throw e;
  });

  if (result instanceof HttpError) {
    if (result.status === 404) notFound();
    return <ErrorPage error={result} reset={() => {}} />;
  }

  const pack = result;
  // built before isHiddenPack narrows: a full Pack also satisfies the HiddenPack shape
  const playPack = pack && { id: params.id, name: pack.name };

  return (
    <>
      <Navbar />
      <main className="flex-1 min-w-0 min-h-0 p-2">
        <div className="flex flex-col h-full rounded-md bg-surface text-on-surface p-4 border border-border">
          {pack === null ? (
            <div className="flex flex-col h-full">
              <Link
                href="/packs"
                className="flex items-center gap-1 self-start text-sm text-on-surface-muted hover:text-on-surface transition-colors duration-150"
              >
                <FiArrowLeft size={14} />
                Packs
              </Link>
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <div className="w-12 h-12 rounded-full bg-surface-raised border border-border flex items-center justify-center text-on-surface-muted">
                  <FiLock size={20} />
                </div>
                <div className="flex flex-col gap-1">
                  <p className="text-base font-semibold text-on-surface">
                    This pack is private
                  </p>
                  <p className="text-sm text-on-surface-muted">
                    You don&apos;t have permission to view this pack.
                  </p>
                </div>
              </div>
            </div>
          ) : isHiddenPack(pack) ? (
            <PackEditor
              initialPack={convertHiddenPackToFormData(pack)}
              readOnly
              hiddenContent
              backHref="/packs"
              author={pack.createdBy}
              playPack={playPack ?? undefined}
            />
          ) : (
            <PackEditor
              initialPack={convertPackToFormData(pack)}
              readOnly
              backHref="/packs"
              packId={params.id}
              playPack={playPack ?? undefined}
            />
          )}
        </div>
      </main>
    </>
  );
}
