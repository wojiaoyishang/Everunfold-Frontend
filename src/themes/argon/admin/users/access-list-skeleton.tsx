import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";

export function AccessListSkeleton({
  invitations = false,
}: {
  invitations?: boolean;
}) {
  return (
    <LoadingSkeleton
      label={invitations ? "正在读取邀请码…" : "正在读取…"}
      variant="list"
    >
      <ul className="access-invitations">
        {[0, 1].map((row) => (
          <li key={row} className="account-actions">
            <SkeletonShape
              kind="line"
              style={{ inlineSize: invitations ? "8ch" : "11ch" }}
            />
            {invitations && (
              <SkeletonShape
                kind="block"
                style={{ inlineSize: "3.5em", blockSize: "1.5em" }}
              />
            )}
            <SkeletonShape
              kind="line"
              style={{ inlineSize: invitations ? "16ch" : "22ch" }}
            />
            <SkeletonShape kind="control" style={{ inlineSize: "6em" }} />
          </li>
        ))}
      </ul>
    </LoadingSkeleton>
  );
}
