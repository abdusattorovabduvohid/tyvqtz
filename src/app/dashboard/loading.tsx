import { Card, SimpleGrid, Skeleton, Stack } from "@mantine/core";

// Пока сервер собирает страницу раздела.
//
// Страницы серверные и тянут данные из базы — на заводском интернете это
// пара секунд. Раньше всё это время экран оставался прежним, и казалось,
// что нажатие не сработало. Теперь сразу видно: полоса под шапкой ползёт,
// на месте страницы — её силуэт.
export default function DashboardLoading() {
  return (
    <div aria-busy="true" style={{ maxWidth: 1200, margin: "0 auto" }}>
      <div className="route-progress" />
      <Skeleton h={30} w="40%" maw={360} radius="md" mb={8} />
      <Skeleton h={14} w="60%" maw={480} radius="md" mb="lg" />
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} p="lg">
            <Stack gap="sm">
              <Skeleton h={16} w="55%" radius="md" />
              <Skeleton h={12} w="35%" radius="md" />
              <Skeleton h={12} radius="md" />
              <Skeleton h={12} w="80%" radius="md" />
            </Stack>
          </Card>
        ))}
      </SimpleGrid>
    </div>
  );
}
