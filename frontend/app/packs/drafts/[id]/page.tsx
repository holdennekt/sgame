import { getDraft, getPack } from "@/app/server-fetch";
import { HttpError } from "@/types/error";
import ErrorPage from "@/app/error";
import Navbar from "@/components/Navbar";
import { notFound } from "next/navigation";
import PackEditor from "../../PackEditor";
import { convertDraftToFormData } from "@/types/pack_draft";
import { convertPackToFormData, isHiddenPack, PackFormData } from "@/types/pack";

// the published pack an edit draft was copied from; highlighting is skipped if it can't be loaded
async function getBaseline(packId: string | null): Promise<PackFormData | undefined> {
  if (!packId) return undefined;
  const pack = await getPack(packId).catch(() => null);
  if (!pack || isHiddenPack(pack)) return undefined;
  return convertPackToFormData(pack);
}

export default async function DraftPage({
  params,
}: {
  params: { id: string };
}) {
  const result = await getDraft(params.id).catch((e: unknown): HttpError => {
    if (e instanceof HttpError) return e;
    throw e;
  });

  if (result instanceof HttpError) {
    if (result.status === 404) notFound();
    return <ErrorPage error={result} reset={() => {}} />;
  }

  const baseline = await getBaseline(result.linkedPackId);

  return (
    <>
      <Navbar />
      <main className="flex-1 min-w-0 min-h-0 p-2">
        <div className="flex flex-col h-full rounded-md bg-surface text-on-surface p-4 border border-border">
          <PackEditor
            initialPack={convertDraftToFormData(result)}
            backHref="/packs/drafts"
            draftId={params.id}
            baseline={baseline}
          />
        </div>
      </main>
    </>
  );
}
