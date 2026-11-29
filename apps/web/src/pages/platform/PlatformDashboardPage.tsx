import { BarChart } from '@mantine/charts';
import { Paper, Progress, SimpleGrid, Skeleton, Stack, Table, Text } from '@mantine/core';
import { IconBuildingHospital, IconCash, IconCreditCard, IconPercentage } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { SERIES_COLORS, monthLabel, shortTl } from '../../components/admin/charts';
import { platformApi } from '../../components/admin/subscriptionApi';
import { DataTable, DateRangeInput, ErrorAlert, Section, StatCard } from '../../components/admin/ui';
import { dateOnlyQuery, useDateRange } from '../../components/admin/utils';
import { money } from '../../lib/format';

export function PlatformDashboardPage() {
  const [range, setRange] = useDateRange(365);
  const q = dateOnlyQuery(range);

  const revenue = useQuery({
    queryKey: ['platform-revenue', q],
    queryFn: () => platformApi.revenue(q),
  });
  const tenants = useQuery({
    queryKey: ['platform-tenants'],
    queryFn: platformApi.tenants,
  });
  const byTenant = useQuery({
    queryKey: ['platform-commissions', q],
    queryFn: () => platformApi.commissions(q),
  });

  const byMonth = useMemo(() => {
    const r = revenue.data;
    if (!r) return [];
    const months = [
      ...new Set([...r.subscriptionsByMonth.map((m) => m.month), ...r.commissionsByMonth.map((m) => m.month)]),
    ].sort();
    return months.map((m) => ({
      ay: monthLabel(m),
      abonelik: r.subscriptionsByMonth.find((x) => x.month === m)?.amountKurus ?? 0,
      komisyon: r.commissionsByMonth.find((x) => x.month === m)?.amountKurus ?? 0,
    }));
  }, [revenue.data]);

  const topTenants = byTenant.data ?? [];
  const maxTenant = Math.max(1, ...topTenants.map((t) => t.amountKurus));
  const t = revenue.data?.totals;

  return (
    <>
      <PageHeader
        title="Gelir ve komisyon"
        description="Platform abonelik gelirleri ve klinik satışlarından alınan komisyonlar"
        actions={<DateRangeInput value={range} onChange={setRange} label={undefined} />}
      />
      <Stack gap="lg">
        {revenue.error ? (
          <ErrorAlert error={revenue.error} />
        ) : !t ? (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} h={100} />
            ))}
          </SimpleGrid>
        ) : (
          <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
            <StatCard label="Toplam gelir" value={money(t.totalKurus)} icon={<IconCash size={20} />} />
            <StatCard
              label="Abonelik"
              value={money(t.subscriptionKurus)}
              hint={`${revenue.data!.subscriptionsByMonth.reduce((s, m) => s + m.count, 0)} ödeme`}
              icon={<IconCreditCard size={20} />}
            />
            <StatCard label="Komisyon" value={money(t.commissionKurus)} icon={<IconPercentage size={20} />} color="indigo" />
            <StatCard
              label="Klinik"
              value={tenants.data?.length ?? '—'}
              hint={`${tenants.data?.filter((x) => x.subscription?.status === 'active').length ?? 0} aktif abonelik`}
              icon={<IconBuildingHospital size={20} />}
              color="cyan"
            />
          </SimpleGrid>
        )}

        <Section title="Aylık gelir" description="Abonelik ödemeleri ve komisyonlar (Türkiye saatine göre ay)">
          <Paper withBorder radius="md" p="md">
            {revenue.isLoading ? (
              <Skeleton h={300} />
            ) : byMonth.length === 0 ? (
              <Text c="dimmed" ta="center" py="xl">
                Bu aralıkta gelir yok
              </Text>
            ) : (
              <BarChart
                h={300}
                data={byMonth}
                dataKey="ay"
                series={[
                  {
                    name: 'abonelik',
                    label: 'Abonelik',
                    color: SERIES_COLORS[0],
                  },
                  {
                    name: 'komisyon',
                    label: 'Komisyon',
                    color: SERIES_COLORS[1],
                  },
                ]}
                type="stacked"
                withLegend
                legendProps={{ verticalAlign: 'bottom' }}
                valueFormatter={(v) => money(v)}
                yAxisProps={{
                  tickFormatter: (v: number) => shortTl(v),
                  width: 80,
                }}
                gridAxis="y"
                maxBarWidth={48}
              />
            )}
          </Paper>
        </Section>

        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
          <Section title="Kliniğe göre komisyon">
            <DataTable
              head={['Klinik', 'Kalem', 'Matrah', 'Komisyon']}
              loading={byTenant.isLoading}
              error={byTenant.error}
              empty={topTenants.length === 0}
              emptyText="Komisyon yok"
              minWidth={420}
            >
              {topTenants.map((r) => (
                <Table.Tr key={r.tenantId}>
                  <Table.Td>
                    <Text size="sm" fw={500}>
                      {r.tenantName}
                    </Text>
                    <Progress value={(r.amountKurus / maxTenant) * 100} size="sm" color={SERIES_COLORS[1]} mt={4} />
                  </Table.Td>
                  <Table.Td>{r.recordCount}</Table.Td>
                  <Table.Td>{money(r.baseKurus)}</Table.Td>
                  <Table.Td fw={600}>{money(r.amountKurus)}</Table.Td>
                </Table.Tr>
              ))}
            </DataTable>
          </Section>
          <Section title="Kliniğe göre abonelik geliri" description="Tüm zamanlar">
            <DataTable
              head={['Klinik', 'Paket', 'Abonelik geliri', 'Komisyon']}
              loading={tenants.isLoading}
              empty={!tenants.data?.length}
              minWidth={480}
            >
              {tenants.data
                ?.slice()
                .sort((a, b) => b.subscriptionRevenueKurus - a.subscriptionRevenueKurus)
                .map((x) => (
                  <Table.Tr key={x.id}>
                    <Table.Td fw={500}>{x.name}</Table.Td>
                    <Table.Td>{x.plan?.name ?? '—'}</Table.Td>
                    <Table.Td fw={600}>{money(x.subscriptionRevenueKurus)}</Table.Td>
                    <Table.Td>{money(x.commissionRevenueKurus)}</Table.Td>
                  </Table.Tr>
                ))}
            </DataTable>
          </Section>
        </SimpleGrid>
      </Stack>
    </>
  );
}
