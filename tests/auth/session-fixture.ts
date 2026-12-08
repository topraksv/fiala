/** For the kit's session test: one of this app's rows naming a photo Storage lacks (imported after its mocks). */
export const namePhoto: ((userId: string) => Promise<void>) | null = async (userId) => {
  const { openHousehold, setPhoto } = await import("../../src/data/cabinet");
  const photo = "data:image/jpeg;base64,AA";
  await setPhoto("cabinets", await openHousehold(userId, "Ev"), { data: photo, thumb: photo });
};
