import React, { useEffect, useState } from 'react';
import { CHARGE_ROWS, computeCharges, sumBoxWeights } from '../../../utils/cargoCharges';
import { View, Text, StyleSheet, TextInput, ScrollView, Platform } from 'react-native';
import colors from '../../../styles/colors';

export default function Step5Charges({ data, update }) {
  const [focusedField, setFocusedField] = useState(null);

  const chargeRows = CHARGE_ROWS;

  // Derived values: box count, total weight (Total Weight row qty) and every amount,
  // computed by the same function used on submit and in the edit screen.
  const boxes = data.boxes || [];
  const boxCount = boxes.length;
  const totalWeight = sumBoxWeights(boxes);
  const charges = computeCharges({ ...data, quantity_total_weight: totalWeight });

  // Mirror the derived values into the form (Review + submit read them).
  useEffect(() => {
    const derived = {
      no_of_boxes: String(boxCount),
      quantity_total_weight: String(totalWeight),
      ...charges,
    };
    Object.entries(derived).forEach(([key, value]) => {
      if (String(data[key] ?? '') !== String(value)) update(key, value);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boxCount, totalWeight, ...Object.values(charges)]);

  // --- RENDER HELPERS ---

  const renderHeader = () => (
    <View style={styles.headerRow}>
      <Text style={[styles.headerText, styles.colCharges]}>Charges</Text>
      <Text style={[styles.headerText, styles.colQty, {textAlign: 'center'}]}>Qty</Text>
      <Text style={[styles.headerText, styles.colRate, {textAlign: 'center'}]}>Unit Rate</Text>
      <Text style={[styles.headerText, styles.colAmount, {textAlign: 'right'}]}>Amount</Text>
    </View>
  );

  const renderRow = (item) => {
    const qtyKey = `quantity_${item.key}`;
    const rateKey = `unit_rate_${item.key}`;
    const amountKey = `amount_${item.key}`;

    return (
      <View key={item.key} style={[styles.rowContainer, item.isDeduction && styles.deductionRow]}>
        {/* Label */}
        <Text style={[styles.rowLabel, item.isDeduction && styles.deductionLabel]} numberOfLines={2}>{item.label}</Text>

        {/* Quantity Input */}
        <View style={styles.colQty}>
            <TextInput 
                style={[
                  styles.input,
                  focusedField === qtyKey && styles.focusedInput,
                  item.readOnlyQty && styles.readOnlyInput
                ]}
                placeholder="0"
                keyboardType="numeric"
                value={item.readOnlyQty ? String(totalWeight) : String(data[qtyKey] ?? '')}
                onChangeText={(t) => update(qtyKey, t)}
                editable={!item.readOnlyQty}
                onFocus={() => setFocusedField(qtyKey)}
                onBlur={() => setFocusedField(null)}
                placeholderTextColor="#D1D5DB"
            />
        </View>

        {/* Unit Rate Input */}
        <View style={styles.colRate}>
             <TextInput 
                style={[styles.input, focusedField === rateKey && styles.focusedInput]}
                placeholder="0.00"
                keyboardType="decimal-pad"
                value={String(data[rateKey] ?? '')}
                onChangeText={(t) => update(rateKey, t)}
                onFocus={() => setFocusedField(rateKey)}
                onBlur={() => setFocusedField(null)}
                placeholderTextColor="#D1D5DB"
            />
        </View>

        {/* Calculated Amount */}
        <View style={styles.colAmount}>
             <Text style={[styles.amountText, item.isDeduction && styles.deductionAmount]}>
                {item.isDeduction && parseFloat(charges[amountKey]) > 0 ? '-' : ''}{charges[amountKey]}
             </Text>
        </View>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Text style={styles.pageTitle}>Charges & Fees</Text>
      <View style={styles.quickSummary}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>Boxes</Text>
          <Text style={styles.summaryValue}>{boxCount}</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryLabel}>Weight</Text>
          <Text style={styles.summaryValue}>{totalWeight.toFixed(2)} KG</Text>
        </View>
      </View>

      {/* Main Table Card */}
      <View style={styles.card}>
        {renderHeader()}
        <View style={styles.divider} />
        <View style={{paddingVertical: 10}}>
             {chargeRows.map(row => renderRow(row))}
        </View>
      </View>

      {/* Footer Summary Card */}
      <View style={styles.footerCard}>
        
        {/* No of Boxes Row */}
        <View style={styles.footerRow}>
             <Text style={styles.footerLabel}>No. Of Boxes</Text>
             <View style={styles.boxCountContainer}>
                 <Text style={styles.boxCountText}>{boxCount}</Text>
             </View>
        </View>

        {/* Total Amount Row */}
        <View style={[styles.footerRow, {marginTop: 15}]}>
             <Text style={styles.totalLabel}>Total Amount</Text>
             <View style={{flexDirection: 'row', alignItems: 'baseline'}}>
                <Text style={styles.totalValue}>{charges.net_total}</Text>
                <Text style={styles.currency}> SAR</Text>
             </View>
        </View>
      </View>
      
      <View style={{height: 40}} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pageTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
    marginTop: 8,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'Roboto',
  },
  quickSummary: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#EEF2FF',
  },
  summaryItem: { flex: 1 },
  summaryLabel: { fontSize: 11, color: '#9CA3AF', fontWeight: '700', textTransform: 'uppercase' },
  summaryValue: { fontSize: 15, color: '#111827', fontWeight: '700', marginTop: 2 },
  summaryDivider: { width: 1, backgroundColor: '#F3F4F6', marginHorizontal: 12 },
  
  // Card
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
    marginBottom: 16,

  },
  
  // Header
  headerRow: { flexDirection: 'row', marginBottom: 12, alignItems: 'center' },
  headerText: { fontSize: 13, fontWeight: '600', color: '#111827' },
  divider: { height: 1, backgroundColor: '#F3F4F6', marginHorizontal: -16 },

  // Columns Widths (Flex based)
  colCharges: { flex: 2.5, paddingRight: 8 }, // Label takes most space
  colQty: { width: 50, alignItems: 'center' },
  colRate: { width: 70, alignItems: 'center', marginLeft: 8 },
  colAmount: { width: 60, alignItems: 'flex-end', marginLeft: 4 },

  // Rows
  rowContainer: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    marginBottom: 14,
    height: 38 
  },
  deductionRow: {
    backgroundColor: '#FFFBFB',
    borderRadius: 8,
    paddingHorizontal: 6,
    marginHorizontal: -6,
  },
  rowLabel: { 
    flex: 2.5, 
    fontSize: 13, 
    color: '#111827', 
    paddingRight: 8 
  },
  deductionLabel: { color: '#991B1B', fontWeight: '600' },
  
  // Inputs
  input: {
    width: '100%',
    height: 38,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 6,
    textAlign: 'center',
    fontSize: 13,
    color: '#111827',
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 6
  },
  readOnlyInput: {
    backgroundColor: '#E5E7EB', // Matches the gray background in UI for Total Weight
    color: '#111827',
    borderColor: '#E5E7EB'
  },
  focusedInput: {
    borderColor: colors.secondary,
    backgroundColor: '#FBFCFF',
  },

  // Amount Text
  amountText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444', // Red color matching UI
  },
  deductionAmount: {
    color: '#991B1B',
  },

  // Footer Card
  footerCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  footerLabel: {
    fontSize: 14,
    color: '#111827',
    fontWeight: '500'
  },
  
  // Box Count Box
  boxCountContainer: {
    backgroundColor: '#E5E7EB',
    borderRadius: 6,
    width: 60,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center'
  },
  boxCountText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827'
  },

  // Total Amount
  totalLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#111827'
  },
  totalValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#EF4444' // Red
  },
  currency: {
    fontSize: 13,
    color: '#9CA3AF', // Gray
    fontWeight: '500'
  }
});
