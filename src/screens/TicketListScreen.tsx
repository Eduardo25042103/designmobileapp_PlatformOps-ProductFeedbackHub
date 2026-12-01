import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Search,
  X,
  ArrowLeft,
  CircleAlert,
  TriangleAlert,
  FlaskConical,
  CheckCircle2,
  FolderOpen,
  Plus,
  LucideIcon,
} from 'lucide-react-native';
import { AppStackParamList } from '../types/navigation';
import { Ticket, TicketPriority, TicketStatus } from '../types/ticket';
import { useTickets } from '../context/TicketContext';
import { TicketCard } from '../components/TicketCard';
import { ConnectionBanner } from '../components/ConnectionBanner';

type TicketListNavigationProp = NativeStackNavigationProp<AppStackParamList, 'TicketList'>;
type TicketListRouteProp = RouteProp<AppStackParamList, 'TicketList'>;

interface FilterOption {
  id: 'ALL' | 'P1' | 'P2' | 'EN_DIAGNOSTICO' | 'RESUELTO';
  label: string;
  icon?: LucideIcon;
  iconColor?: string;
}

const FILTER_OPTIONS: FilterOption[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'P1', label: 'P1 Críticos', icon: CircleAlert, iconColor: '#EF4444' },
  { id: 'P2', label: 'P2 Alta', icon: TriangleAlert, iconColor: '#F59E0B' },
  { id: 'EN_DIAGNOSTICO', label: 'En Diagnóstico', icon: FlaskConical, iconColor: '#818CF8' },
  { id: 'RESUELTO', label: 'Resueltos', icon: CheckCircle2, iconColor: '#10B981' },
];

export const TicketListScreen: React.FC = () => {
  const navigation = useNavigation<TicketListNavigationProp>();
  const route = useRoute<TicketListRouteProp>();
  const { tickets, loading, refreshTickets } = useTickets();
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<'ALL' | 'P1' | 'P2' | 'EN_DIAGNOSTICO' | 'RESUELTO'>(
    (route.params?.filterPriority as any) || (route.params?.filterStatus as any) || 'ALL'
  );

  useEffect(() => {
    if (route.params?.filterPriority === 'P1' || route.params?.filterPriority === 'P2') {
      setSelectedFilter(route.params.filterPriority);
    } else if (
      route.params?.filterStatus === 'EN_DIAGNOSTICO' ||
      route.params?.filterStatus === 'RESUELTO'
    ) {
      setSelectedFilter(route.params.filterStatus);
    }
  }, [route.params?.filterPriority, route.params?.filterStatus]);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshTickets();
    setRefreshing(false);
  };

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      // Filtro por texto (código, título o cliente)
      const matchesSearch =
        t.codigo.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.titulo.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.clienteNombre.toLowerCase().includes(searchQuery.toLowerCase());

      if (!matchesSearch) return false;

      // Filtro por chip
      if (selectedFilter === 'P1') return t.prioridad === 'P1';
      if (selectedFilter === 'P2') return t.prioridad === 'P2';
      if (selectedFilter === 'EN_DIAGNOSTICO') return t.estado === 'EN_DIAGNOSTICO';
      if (selectedFilter === 'RESUELTO') return t.estado === 'RESUELTO';

      return true;
    });
  }, [tickets, searchQuery, selectedFilter]);

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Bandeja de Incidencias</Text>
          <Text style={styles.subtitle}>
            {filteredTickets.length} tickets encontrados • SLA activo
          </Text>
        </View>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => {
            if (navigation.canGoBack()) {
              navigation.popToTop();
            } else {
              navigation.replace('Home');
            }
          }}
        >
          <ArrowLeft size={13} color="#818CF8" />
          <Text style={styles.backButtonText}>Inicio</Text>
        </TouchableOpacity>
      </View>

      {/* Online/Offline & SQLite Sync Banner */}
      <ConnectionBanner />

      {/* Search Input */}
      <View style={styles.searchContainer}>
        <Search size={15} color="#64748B" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Buscar por código (#TK-...), cliente o título..."
          placeholderTextColor="#64748B"
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <X size={15} color="#94A3B8" />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter Chips */}
      <View style={styles.chipsScroll}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={FILTER_OPTIONS}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const isSelected = selectedFilter === item.id;
            const IconComp = item.icon;
            return (
              <TouchableOpacity
                style={[styles.chip, isSelected && styles.chipSelected]}
                onPress={() => setSelectedFilter(item.id)}
              >
                {IconComp && (
                  <IconComp
                    size={12}
                    color={isSelected ? '#818CF8' : item.iconColor || '#94A3B8'}
                  />
                )}
                <Text
                  style={[styles.chipText, isSelected && styles.chipTextSelected]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {/* Tickets List */}
      {loading ? (
        <View style={styles.loaderCenter}>
          <ActivityIndicator size="large" color="#6366F1" />
          <Text style={styles.loadingText}>Cargando telemetría de incidencias...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredTickets}
          keyExtractor={(item) => item.localUuid || item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#6366F1"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconContainer}>
                <FolderOpen size={36} color="#64748B" />
              </View>
              <Text style={styles.emptyTitle}>No hay tickets para este filtro</Text>
              <Text style={styles.emptySubtitle}>
                Prueba ajustando el criterio de búsqueda o seleccionando otro filtro.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <TicketCard
              ticket={item}
              onPress={() =>
                navigation.navigate('TicketDetail', {
                  ticketId: item.localUuid || item.id,
                })
              }
            />
          )}
        />
      )}

      {/* Floating Action Button (FAB) */}
      <TouchableOpacity
        style={styles.fab}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('TicketForm')}
      >
        <Plus size={24} color="#FFFFFF" strokeWidth={2.5} />
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#F8FAFC',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
  },
  backButtonText: {
    color: '#818CF8',
    fontSize: 12,
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    marginHorizontal: 20,
    marginTop: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 12,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 40,
    color: '#F8FAFC',
    fontSize: 13,
  },
  clearText: {
    color: '#64748B',
    fontSize: 14,
    padding: 4,
  },
  chipsScroll: {
    paddingVertical: 12,
    paddingLeft: 20,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#334155',
    marginRight: 8,
  },
  chipSelected: {
    backgroundColor: 'rgba(99, 102, 241, 0.2)',
    borderColor: '#6366F1',
  },
  chipText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: '#818CF8',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 80,
  },
  loaderCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: '#94A3B8',
    fontSize: 13,
    marginTop: 12,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyIconContainer: {
    marginBottom: 12,
  },
  emptyTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '600',
  },
  emptySubtitle: {
    color: '#64748B',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 240,
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 20,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#6366F1',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
});
