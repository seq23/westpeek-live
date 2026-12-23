import { MilesEmailForm } from "@/components/miles/MilesEmailForm";
import { LocalTime } from "@/components/shared/LocalTime";
import { SectionCard } from "@/components/shared/SectionCard";
import { approveMilesTemplateAction, testMilesTemplateAction } from "@/lib/actions/milesActions";
import { getWorkspaceActor } from "@/lib/auth/workspaceActor";
import { SAMPLE_FACTS } from "@/services/miles/templateTest";
import { fillTemplate, templateHash, templateStandings } from "@/services/miles/templates";
import { MILES_STANDING_LINE } from "@/services/miles/voice";

/** The five emails Miles may send by himself, word for word, and a partner's yes on each. */
export async function MilesTemplatesPanel() {
  const [actor, standings] = await Promise.all([getWorkspaceActor(), templateStandings().catch(() => undefined)]);
  const partner = actor?.kind === "owner";
  const hashes = await Promise.all((standings || []).map((item) => templateHash(item.template)));
  return (
    <div id="miles-emails" className="scroll-mt-24" data-testid="miles-templates-panel">
      <SectionCard title="Miles · AI producer: emails">
        {!standings ? <p className="text-sm text-amber-900" data-testid="miles-templates-unreadable">These approvals could not be read. While they can&rsquo;t be read, nothing sends.</p> : (
          <>
            <p className="max-w-[65ch] text-sm leading-6 text-slate-700">Nothing here sends until Scooter or Sequoia approves the words and someone switches reminders on for an event, on its Communications page. The details shown are made up.</p>
            <ul className="mt-4 divide-y divide-slate-200">
              {standings.map(({ template, approved, changedSince, approval }, index) => (
                <li key={template.id} className="py-5" data-testid={`miles-template-${template.id}`} data-approved={approved}>
                  <h3 className="text-base font-semibold text-slate-950">{template.name}</h3>
                  <p className={`mt-1 text-sm font-semibold ${approved ? "text-emerald-800" : "text-amber-900"}`} data-testid={`miles-template-state-${template.id}`}>
                    {approved && approval ? <>Approved by {approval.changedBy}, <LocalTime iso={approval.changedAt} mode="datetime" /></> : changedSince ? "The words changed since the last yes. Waiting for Scooter's yes." : "Draft. Waiting for Scooter's yes."}
                  </p>
                  <p className="mt-1 max-w-[65ch] text-sm text-slate-700">{template.goesTo}</p>
                  <div className="mt-3 max-w-[65ch] rounded-2xl border border-slate-200 p-4 text-sm leading-6 text-slate-950">
                    <p className="font-semibold">{fillTemplate(template.subject, SAMPLE_FACTS)}</p>
                    <p className="mt-2 whitespace-pre-line">{fillTemplate(template.body, SAMPLE_FACTS)}</p>
                    <p className="mt-3 text-slate-700">Button: {template.button}</p>
                    <p className="mt-3 text-slate-700">{MILES_STANDING_LINE}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-start gap-3">
                    {approved
                      ? <MilesEmailForm key="stop" action={approveMilesTemplateAction} fields={{ template: template.id, approved: "no" }} label="Stop this email" testId={`miles-approve-${template.id}`} />
                      : <MilesEmailForm key="approve" action={approveMilesTemplateAction} fields={{ template: template.id, approved: "yes", textHash: hashes[index] }} label="Approve these words" solid disabled={!partner} testId={`miles-approve-${template.id}`} />}
                    <MilesEmailForm action={testMilesTemplateAction} fields={{ template: template.id }} label="Send Sequoia a TEST" disabled={!actor || actor.kind === "operator"} testId={`miles-test-${template.id}`} />
                  </div>
                </li>
              ))}
            </ul>
            {partner ? null : <p className="text-sm text-slate-700">Approving takes the owner login (Scooter or Sequoia).</p>}
          </>
        )}
      </SectionCard>
    </div>
  );
}
