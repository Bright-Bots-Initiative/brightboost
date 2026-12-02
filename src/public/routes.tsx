import { lazy, type ComponentType } from "react";
import { Route } from "react-router-dom";
import { PUBLIC_ENTRY_LANGUAGES, publicPages, publicPath } from "./pages";

// Keep public views lazy in the client, including the standalone game bundles.
type ViewProps = { plan?: string; audience?: string; isPublic?: boolean };
const loaders = import.meta.glob<{ default: ComponentType<ViewProps> }>([
  "/src/pages/{Index,ForTeachers,ForFamilies,ForReviewers,Parents,ParentGuide,AudiencePlaceholder,PlanDetail,ShowcaseMode,TryDemo,GreatWorkDemo,Waterworks,BiomeBuddy,BiomeBuddyShare,BiomeBuddyReview,PrivacyPolicy,TermsOfService,FeedbackPage,Donate}.tsx",
  "/src/components/pathways/PathwaysAbout.tsx",
]);
const views = Object.fromEntries(
  Object.entries(loaders).map(([file, load]) => [file, lazy(load)]),
);

export const publicRoutes = publicPages.flatMap((page) => {
  const View = views[`/src/${page.view}.tsx`];
  if (!View) throw new Error(`Missing public view for ${page.path}`);
  const props: ViewProps = {};
  if (page.path.startsWith("/plans/")) props.plan = page.path.split("/")[2];
  if (page.path === "/students" || page.path === "/organizations")
    props.audience = page.path.slice(1);
  if (page.path === "/showcase") props.isPublic = true;
  return PUBLIC_ENTRY_LANGUAGES.map((language) => {
    const path = publicPath(page.path, language);
    return (
      <Route
        key={path}
        caseSensitive
        path={path}
        element={<View {...props} />}
      />
    );
  });
});
