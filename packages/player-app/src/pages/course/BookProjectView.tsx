import React from "react";
import type { MilestoneProject } from "@atelier/schema";
import { InlineFormattedText } from "@atelier/ui-primitives";

/** Read-only project brief. Working through milestones is a separate workspace. */
export function BookProjectView({
  project,
  unlockTitle,
}: {
  project: MilestoneProject;
  /** Title of the chapter to finish first, or null once unlocked. */
  unlockTitle: string | null;
}) {
  return (
    <div className="al-project">
      {unlockTitle ? (
        <p className="al-project__lock">
          Best started after you finish “{unlockTitle}”. You can read ahead now.
        </p>
      ) : null}
      <div>
        <InlineFormattedText text={project.brief} blockifyCode />
      </div>
      <ol className="al-project__milestones">
        {project.milestones.map((milestone, index) => (
          <li key={milestone.id}>
            <h3 className="al-project__h3">
              <span className="al-tabular">{index + 1}.</span> {milestone.title}
            </h3>
            <div>
              <InlineFormattedText text={milestone.brief} blockifyCode />
            </div>
            {milestone.acceptanceChecks.length > 0 ? (
              <>
                <h4 className="al-project__h4">Done when</h4>
                <ul>
                  {milestone.acceptanceChecks.map((check) => (
                    <li key={check}>
                      <InlineFormattedText text={check} />
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {milestone.rubric.length > 0 ? (
              <>
                <h4 className="al-project__h4">Reviewed for</h4>
                <ul>
                  {milestone.rubric.map((point) => (
                    <li key={point}>
                      <InlineFormattedText text={point} />
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
