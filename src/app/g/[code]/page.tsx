import { GroupMenu } from "@/components/GroupMenu";

export default async function GroupPage({ params }: { params: Promise<{ code: string }> }) {
  return <GroupMenu code={(await params).code} />;
}
