export function profileObject<
  T extends { userData: Record<string, unknown>; name: string },
>(object: T, category: string, feature = "", name = ""): T {
  object.userData.profileCategory = category;
  object.userData.profileFeature = feature;
  if (name) object.name = name;
  return object;
}
