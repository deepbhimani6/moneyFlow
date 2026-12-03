import React, { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Box,
  Typography,
  Button,
  Paper,
  Chip,
  Avatar,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  TablePagination,
  Stack,
  CircularProgress,
  TextField,
  InputAdornment,
  Card,
  CardContent,
  Breadcrumbs,
  Link,
  Divider,
  Checkbox,
  Tooltip,
  IconButton,
  Menu,
  MenuItem,
  Alert,
  TableSortLabel,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SearchIcon from "@mui/icons-material/Search";
import FilterListIcon from "@mui/icons-material/FilterList";
import CallReceivedIcon from "@mui/icons-material/CallReceived";
import PaymentIcon from "@mui/icons-material/Payment";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import { memberService, entryService, toPayService } from "../services/api";
import { formatDate, formatAmount, capitalizeName, compareEntriesLatestFirst, toInputTimeFormat } from "../utils/formatters";
import AppToast from "../components/AppToast";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import MemberDetailFilterModal, { defaultMemberDetailFilters } from "../modals/MemberDetailFilterModal";
import EditEntryModal from "../modals/EditEntryModal";
import EditToPayModal from "../modals/EditToPayModal";
import DeleteConfirmModal from "../modals/DeleteConfirmModal";

const MemberDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [filters, setFilters] = useState(defaultMemberDetailFilters);
  const [searchQuery, setSearchQuery] = useState("");

  // Pagination
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Selection & Bulk Actions
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkAnchorEl, setBulkAnchorEl] = useState(null);
  const [statusMenuAnchorEl, setStatusMenuAnchorEl] = useState(null);
  const [editingEntry, setEditingEntry] = useState(null);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });

  const groupIdsByDirection = (items) => {
    const receiveIds = [];
    const payIds = [];
    for (const item of items) {
      if (item.directionType === "receive") {
        receiveIds.push(item._id);
      } else {
        payIds.push(item._id);
      }
    }
    return { receiveIds, payIds };
  };

  const handleToggleStatus = async (entry) => {
    if (entry.type === "Installment") {
      setSnackbar({
        open: true,
        message: "Installment entries always remain Paid/Received.",
        severity: "info",
      });
      return;
    }
    if (entry.isAutoSettled) {
      setSnackbar({
        open: true,
        message: "Status cannot be changed for auto-settled entries.",
        severity: "warning",
      });
      return;
    }

    if (entry.canEdit === false) {
      setSnackbar({
        open: true,
        message: "Only the creator of this entry can change the status.",
        severity: "warning",
      });
      return;
    }

    const isReceive = entry.directionType === "receive";
    const current = entry.paymentStatus;
    let nextStatus;
    if (isReceive) {
      nextStatus = current === "Received" ? "Pending" : "Received";
    } else {
      nextStatus = current === "Paid" ? "Pending" : "Paid";
    }

    // Optimistically update status locally immediately for instant feedback
    setData((prev) => {
      if (!prev) return prev;
      const updatedEntries = (prev.entries || []).map((item) =>
        item._id === entry._id ? { ...item, paymentStatus: nextStatus } : item
      );
      return { ...prev, entries: updatedEntries };
    });

    try {
      if (isReceive) {
        await entryService.updateEntry(entry._id, { paymentStatus: nextStatus });
      } else {
        await toPayService.updateToPayEntry(entry._id, { paymentStatus: nextStatus });
      }

      setSnackbar({
        open: true,
        message: `Status updated to ${nextStatus}.`,
        severity: "success",
      });

      // Background silent sync without full screen loading spinner
      fetchMemberDetail(false);
    } catch (err) {
      console.error(err);
      // Revert status on failure
      setData((prev) => {
        if (!prev) return prev;
        const revertedEntries = (prev.entries || []).map((item) =>
          item._id === entry._id ? { ...item, paymentStatus: current } : item
        );
        return { ...prev, entries: revertedEntries };
      });
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed to update status.",
        severity: "error",
      });
    }
  };

  const handleBulkChangeStatus = async (target) => {
    setStatusMenuAnchorEl(null);
    setBulkAnchorEl(null);

    const selectedEntries = entries.filter((e) => selectedIds.includes(e._id));
    const nonAutoSettled = selectedEntries.filter((e) => !e.isAutoSettled);
    if (nonAutoSettled.length === 0 && selectedEntries.length > 0) {
      setSnackbar({
        open: true,
        message: "Status cannot be changed for auto-settled entries.",
        severity: "warning",
      });
      return;
    }
    const editableEntries = nonAutoSettled.filter((e) => e.canEdit !== false);

    if (editableEntries.length === 0) {
      setSnackbar({
        open: true,
        message: "None of the selected entries can be updated because you are not their creator.",
        severity: "warning",
      });
      return;
    }

    const { receiveIds, payIds } = groupIdsByDirection(editableEntries);

    try {
      let updatedCount = 0;
      if (receiveIds.length > 0) {
        const statusVal = target === "Settled" ? "Received" : "Pending";
        const res = await entryService.bulkUpdateStatus(receiveIds, statusVal);
        updatedCount += res.updatedCount || receiveIds.length;
      }
      if (payIds.length > 0) {
        const statusVal = target === "Settled" ? "Paid" : "Pending";
        const res = await toPayService.bulkUpdateStatus(payIds, statusVal);
        updatedCount += res.updatedCount || payIds.length;
      }

      setSnackbar({
        open: true,
        message: `Updated status for ${updatedCount} entries to ${target === "Settled" ? "Settled" : "Pending"}.`,
        severity: "success",
      });
      setSelectedIds([]);
      // Silent refresh without full-page spinner
      fetchMemberDetail(false);
    } catch (err) {
      console.error(err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed bulk status update.",
        severity: "error",
      });
    }
  };

  const handleBulkEdit = () => {
    setBulkAnchorEl(null);
    if (selectedIds.length !== 1) return;
    const target = entries.find((e) => e._id === selectedIds[0]);
    if (!target) return;
    if (target.canEdit === false || !(target.isMine || target.creatorName === "You")) {
      setSnackbar({
        open: true,
        message: "Only the creator of this entry can edit it.",
        severity: "warning",
      });
      return;
    }
    setEditingEntry(target);
  };

  const handleConfirmBulkDelete = async () => {
    if (validDeletableEntries.length === 0) return;
    const { receiveIds, payIds } = groupIdsByDirection(validDeletableEntries);
    try {
      setActionLoading(true);
      let deletedCount = 0;
      if (receiveIds.length > 0) {
        const res = await entryService.bulkDelete(receiveIds);
        deletedCount += res.deletedCount || receiveIds.length;
      }
      if (payIds.length > 0) {
        const res = await toPayService.bulkDelete(payIds);
        deletedCount += res.deletedCount || payIds.length;
      }

      const remainingCount = Math.max(0, filteredEntries.length - deletedCount);
      if (remainingCount <= page * rowsPerPage && page > 0) {
        setPage(Math.max(0, Math.ceil(remainingCount / rowsPerPage) - 1));
      }

      setSnackbar({
        open: true,
        message: `${deletedCount} ${deletedCount === 1 ? "entry" : "entries"} deleted successfully.`,
        severity: "success",
      });
      setSelectedIds([]);
      setConfirmBulkDeleteOpen(false);
      fetchMemberDetail(false);
    } catch (err) {
      console.error(err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed bulk deletion.",
        severity: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const disabledCheckboxIcon = (
    <Box
      component="span"
      sx={{
        width: 20,
        height: 20,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Box
        component="span"
        sx={{
          width: 15,
          height: 15,
          borderRadius: "2px",
          bgcolor: "rgba(0, 0, 0, 0.26)",
        }}
      />
    </Box>
  );

  const renderRowCheckbox = (entry, isMyEntry, isSelected, checkboxSx) => (
    <Tooltip title={!isMyEntry ? "Cannot select entries created by another member" : ""}>
      <span style={{ display: "inline-flex", cursor: !isMyEntry ? "not-allowed" : "default" }}>
        <Checkbox
          size="small"
          disabled={!isMyEntry}
          checked={isSelected}
          onChange={() => handleSelectOne(entry._id)}
          {...(!isMyEntry ? { icon: disabledCheckboxIcon } : {})}
          sx={checkboxSx}
        />
      </span>
    </Tooltip>
  );

  const renderTypeChip = (entry) => {
    const isSplit = Boolean(entry.isSplit) || entry.type === "Split";
    if (isSplit) {
      return (
        <Chip
          icon={<CallSplitIcon sx={{ "&&": { fontSize: 14 } }} />}
          label="Split"
          size="small"
          color="info"
          variant="outlined"
          sx={{ height: 24, fontSize: "0.74rem", fontWeight: 600 }}
        />
      );
    }

    return (
      <Chip
        label={entry.type || "Expense"}
        size="small"
        variant="outlined"
        color={
          entry.type === "Loan"
            ? "warning"
            : entry.type === "Expense"
            ? "error"
            : entry.type === "Installment"
            ? "secondary"
            : "default"
        }
        sx={{ height: 24, fontSize: "0.74rem", fontWeight: 600 }}
      />
    );
  };

  const renderStatusChip = (entry) => {
    const isPending = entry.paymentStatus === "Pending";
    const isAutoSettled = Boolean(entry.isAutoSettled);
    const isInstallment = entry.type === "Installment";
    const isOtherCreator = entry.canEdit === false;
    const canChangeStatus = !isOtherCreator && !isAutoSettled && !isInstallment;

    const chip = (
      <Chip
        label={entry.paymentStatus}
        size="small"
        color={isPending ? "warning" : "success"}
        variant="outlined"
        clickable={canChangeStatus}
        onClick={canChangeStatus ? (e) => { e.stopPropagation(); handleToggleStatus(entry); } : undefined}
        sx={{
          fontWeight: 600,
          cursor: canChangeStatus ? "pointer" : "not-allowed",
          opacity: canChangeStatus ? 1 : 0.8,
        }}
      />
    );

    if (isOtherCreator) {
      return (
        <Tooltip title="Only the creator of this entry can change the status">
          <span style={{ display: "inline-block", cursor: "not-allowed" }}>
            {chip}
          </span>
        </Tooltip>
      );
    }

    if (isAutoSettled) {
      return (
        <Tooltip title="Status cannot be changed for auto-settled entries">
          <span style={{ display: "inline-block", cursor: "not-allowed" }}>
            {chip}
          </span>
        </Tooltip>
      );
    }

    if (isInstallment) {
      return (
        <Tooltip title="Installment entries always remain Paid/Received">
          <span style={{ display: "inline-block", cursor: "not-allowed" }}>
            {chip}
          </span>
        </Tooltip>
      );
    }

    return chip;
  };

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.direction && filters.direction !== "all") count++;
    if (filters.type && filters.type !== "All") count++;
    if (filters.status && filters.status !== "All") count++;
    if (filters.startDate) count++;
    if (filters.endDate) count++;
    if (filters.minAmount !== "" && filters.minAmount !== undefined && filters.minAmount !== null) count++;
    if (filters.maxAmount !== "" && filters.maxAmount !== undefined && filters.maxAmount !== null) count++;
    if (filters.description && filters.description.trim()) count++;
    return count;
  }, [filters]);

  const fetchMemberDetail = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true);
      const res = await memberService.getMemberEntriesDetail(id);
      if (res.success) {
        setData(res.data);
        const validIds = new Set((res.data?.entries || []).map((e) => e._id));
        setSelectedIds((prev) => prev.filter((item) => validIds.has(item)));
      }
    } catch (err) {
      console.error("Error fetching member details:", err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    if (id) {
      fetchMemberDetail();
    }
  }, [id]);

  useRealtimeSync(
    ["members", "users", "to-receive", "to-pay", "profile"],
    () => {
      if (id) fetchMemberDetail(false);
    },
    { enabled: Boolean(id) }
  );

  const member = data?.member;
  const stats = data?.stats || {
    pendingReceiveAmount: 0,
    pendingPayAmount: 0,
    netBalance: 0,
    totalEntries: 0,
    receiveEntriesCount: 0,
    payEntriesCount: 0,
  };
  const entries = data?.entries || [];

  const selectedEntries = useMemo(
    () => entries.filter((e) => selectedIds.includes(e._id)),
    [entries, selectedIds]
  );

  const validDeletableEntries = useMemo(
    () => selectedEntries.filter((e) => e.canEdit !== false && (e.isMine || e.creatorName === "You")),
    [selectedEntries]
  );

  const singleEditableEntry = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return validDeletableEntries.length === 1 ? validDeletableEntries[0] : null;
  }, [selectedIds.length, validDeletableEntries]);

  // Filter entries
  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      // Direction filter
      if (filters.direction === "receive" && e.directionType !== "receive") return false;
      if (filters.direction === "pay" && e.directionType !== "pay") return false;

      // Type filter
      if (filters.type && filters.type !== "All") {
        const t = (e.type || "").toLowerCase();
        if (t !== filters.type.toLowerCase()) return false;
      }

      // Status filter
      if (filters.status === "Pending" && e.paymentStatus !== "Pending") return false;
      if (filters.status === "Settled" && e.paymentStatus !== "Received" && e.paymentStatus !== "Paid") return false;

      // Date range filter
      if (filters.startDate && (!e.date || e.date < filters.startDate)) return false;
      if (filters.endDate && (!e.date || e.date > filters.endDate)) return false;

      // Amount range filter
      const amt = Number(e.amount) || 0;
      if (filters.minAmount !== "" && filters.minAmount !== undefined && filters.minAmount !== null && amt < Number(filters.minAmount)) return false;
      if (filters.maxAmount !== "" && filters.maxAmount !== undefined && filters.maxAmount !== null && amt > Number(filters.maxAmount)) return false;

      // Description filter
      if (filters.description && !(e.description || "").toLowerCase().includes(filters.description.toLowerCase().trim())) {
        return false;
      }

      // Search keyword
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const desc = (e.description || "").toLowerCase();
        const type = (e.type || "").toLowerCase();
        const amtStr = String(e.amount);
        const date = (e.date || "").toLowerCase();
        const creator = (e.creatorName || "").toLowerCase();
        if (!desc.includes(q) && !type.includes(q) && !amtStr.includes(q) && !date.includes(q) && !creator.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [entries, filters, searchQuery]);

  // Table Sorting state (default: latest date & time first)
  const [order, setOrder] = useState("desc");
  const [orderBy, setOrderBy] = useState("date");

  const handleRequestSort = (property) => {
    const isAsc = orderBy === property && order === "asc";
    setOrder(isAsc ? "desc" : "asc");
    setOrderBy(property);
  };

  // Sort entries comparator: strictly latest date & time first, no random order
  const sortedEntries = useMemo(() => {
    return [...filteredEntries].sort((a, b) => {
      if (orderBy === "date") {
        return order === "asc"
          ? -compareEntriesLatestFirst(a, b)
          : compareEntriesLatestFirst(a, b);
      }

      if (orderBy === "time") {
        const timeA = toInputTimeFormat(a.time);
        const timeB = toInputTimeFormat(b.time);
        if (timeA !== timeB) {
          return order === "asc" ? timeA.localeCompare(timeB) : timeB.localeCompare(timeA);
        }
        return compareEntriesLatestFirst(a, b);
      }

      let aVal = a[orderBy];
      let bVal = b[orderBy];

      if (orderBy === "amount") {
        aVal = Number(a.amount || 0);
        bVal = Number(b.amount || 0);
      } else if (orderBy === "direction") {
        aVal = (a.direction || "").toLowerCase();
        bVal = (b.direction || "").toLowerCase();
      } else if (orderBy === "type") {
        aVal = (a.type || "").toLowerCase();
        bVal = (b.type || "").toLowerCase();
      } else if (orderBy === "paymentStatus") {
        aVal = (a.paymentStatus || "").toLowerCase();
        bVal = (b.paymentStatus || "").toLowerCase();
      } else if (typeof aVal === "string") {
        aVal = aVal.toLowerCase();
        bVal = (bVal || "").toLowerCase();
      }

      if (aVal < bVal) return order === "asc" ? -1 : 1;
      if (aVal > bVal) return order === "asc" ? 1 : -1;
      // Secondary tie-breaker: always sort latest to oldest date & time, never random!
      return compareEntriesLatestFirst(a, b);
    });
  }, [filteredEntries, order, orderBy]);

  // Entries created by current user ("You") that can be selected
  const selectableFilteredEntries = useMemo(() => {
    return sortedEntries.filter((e) => e.isMine || e.creatorName === "You");
  }, [sortedEntries]);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(selectableFilteredEntries.map((e) => e._id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (entryId) => {
    const target = entries.find((e) => e._id === entryId);
    if (target && !(target.isMine || target.creatorName === "You")) {
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(entryId) ? prev.filter((i) => i !== entryId) : [...prev, entryId]
    );
  };

  const handleChangePage = (event, newPage) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  if (loading) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "60vh" }}>
        <CircularProgress size={40} />
      </Box>
    );
  }

  if (!member) {
    return (
      <Box sx={{ p: 4, textAlign: "center" }}>
        <Typography variant="h6" color="text.secondary">
          Member not found
        </Typography>
        <Button startIcon={<ArrowBackIcon />} onClick={() => navigate("/members")} sx={{ mt: 2 }}>
          Back to Members
        </Button>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 1.5, sm: 2.5, md: 3 }, maxWidth: 1200, mx: "auto", width: "100%", boxSizing: "border-box" }}>
      {/* 1. Header & Navigation */}
      <Box sx={{ mb: 2.5 }}>
        <Breadcrumbs sx={{ mb: 1, fontSize: "0.85rem" }}>
          <Link underline="hover" color="inherit" onClick={() => navigate("/members")} sx={{ cursor: "pointer", display: "flex", alignItems: "center" }}>
            Members
          </Link>
          <Typography color="text.primary" sx={{ fontWeight: 600 }}>
            {capitalizeName(member.fullName)}
          </Typography>
        </Breadcrumbs>

        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1.5 }}>
          <Button startIcon={<ArrowBackIcon sx={{ fontSize: 16 }} />} onClick={() => navigate("/members")} variant="outlined" size="small" sx={{ textTransform: "none", borderRadius: 2, height: 30, fontSize: "0.8rem", px: 1.25, fontWeight: 600 }}>
            Back to Members
          </Button>

          {member.hasJoined ? <Chip icon={<CheckCircleOutlineIcon sx={{ "&&": { fontSize: 16 } }} />} label="Joined Member" color="success" size="small" sx={{ fontWeight: 600 }} /> : member.inviteSent ? <Chip label="Invite Sent" color="primary" variant="outlined" size="small" sx={{ fontWeight: 600 }} /> : <Chip label="Pending Registration" size="small" variant="outlined" />}
        </Box>
      </Box>

      <Stack spacing={{ xs: 2, sm: 2.5 }}>
        {/* 2. Member Profile Card */}
        <Paper
          elevation={0}
          sx={{
            p: { xs: 2, sm: 2.5 },
            borderRadius: 3,
            border: "1px solid #e2e8f0",
            bgcolor: "#ffffff",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
            <Avatar
              sx={{
                width: { xs: 48, sm: 56 },
                height: { xs: 48, sm: 56 },
                bgcolor: member.avatarColor || "#1976d2",
                fontSize: { xs: "1.25rem", sm: "1.5rem" },
                fontWeight: 700,
              }}
            >
              {(member.fullName || "M")[0].toUpperCase()}
            </Avatar>

            <Box sx={{ flexGrow: 1, minWidth: 0, overflow: "hidden" }}>
              <Typography variant="h5" sx={{ fontWeight: 800, fontSize: { xs: "1.2rem", sm: "1.45rem" }, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {capitalizeName(member.fullName)}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 2, mt: 0.5, flexWrap: "wrap", minWidth: 0 }}>
                {member.email && (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "#64748b", minWidth: 0, maxWidth: "100%" }}>
                    <EmailOutlinedIcon sx={{ fontSize: 16, flexShrink: 0 }} />
                    <Typography variant="body2" sx={{ fontSize: "0.85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", wordBreak: "break-all" }}>
                      {member.email}
                    </Typography>
                  </Box>
                )}
                {member.phoneNumber && (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "#64748b", minWidth: 0, maxWidth: "100%" }}>
                    <PhoneOutlinedIcon sx={{ fontSize: 16, flexShrink: 0 }} />
                    <Typography variant="body2" sx={{ fontSize: "0.85rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {member.phoneNumber}
                    </Typography>
                  </Box>
                )}
              </Box>
            </Box>
          </Box>
        </Paper>

        {/* 3. Financial Summary Cards (CSS Grid) */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: {
              xs: "repeat(2, 1fr)",
              sm: "repeat(3, 1fr)",
            },
            gap: { xs: 1.5, sm: 2 },
            width: "100%",
            boxSizing: "border-box",
          }}
        >
          {/* Card 1: Pending to Receive */}
          <Card
            elevation={0}
            sx={{
              borderRadius: 3,
              border: "1px solid #bfdbfe",
              bgcolor: "#f0f9ff",
              p: 1.5,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
              <Typography variant="caption" sx={{ fontWeight: 700, color: "#0284c7", fontSize: "0.72rem" }}>
                Pending Receive
              </Typography>
              <Box sx={{ width: 28, height: 28, borderRadius: "50%", bgcolor: "rgba(2, 132, 199, 0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <CallReceivedIcon sx={{ fontSize: 16, color: "#0284c7" }} />
              </Box>
            </Box>
            <Typography variant="h6" sx={{ fontWeight: 800, color: "#0369a1", fontSize: { xs: "1.15rem", sm: "1.3rem" } }}>
              ₹ {formatAmount(stats.pendingReceiveAmount)}
            </Typography>
            <Typography variant="caption" sx={{ color: "#64748b", fontSize: "0.7rem", mt: 0.25 }}>
              Member owes you
            </Typography>
          </Card>

          {/* Card 2: Pending to Pay */}
          <Card
            elevation={0}
            sx={{
              borderRadius: 3,
              border: "1px solid #fed7aa",
              bgcolor: "#fff7ed",
              p: 1.5,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
              <Typography variant="caption" sx={{ fontWeight: 700, color: "#ea580c", fontSize: "0.72rem" }}>
                Pending Pay
              </Typography>
              <Box sx={{ width: 28, height: 28, borderRadius: "50%", bgcolor: "rgba(234, 88, 12, 0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <PaymentIcon sx={{ fontSize: 16, color: "#ea580c" }} />
              </Box>
            </Box>
            <Typography variant="h6" sx={{ fontWeight: 800, color: "#c2410c", fontSize: { xs: "1.15rem", sm: "1.3rem" } }}>
              ₹ {formatAmount(stats.pendingPayAmount)}
            </Typography>
            <Typography variant="caption" sx={{ color: "#64748b", fontSize: "0.7rem", mt: 0.25 }}>
              You owe member
            </Typography>
          </Card>

          {/* Card 3: Final Receive / Final Pay (Hero Final Amount Card) */}
          {(() => {
            const isMoreReceive = stats.pendingReceiveAmount > stats.pendingPayAmount;
            const isMorePay = stats.pendingPayAmount > stats.pendingReceiveAmount;
            const finalAmount = Math.abs(stats.pendingReceiveAmount - stats.pendingPayAmount);
            const finalTitle = isMoreReceive ? "Final Receive" : isMorePay ? "Final Pay" : "All Settled";
            const finalSubtitle = isMoreReceive ? "You will receive" : isMorePay ? "You will pay" : "All settled";

            return (
              <Card
                elevation={0}
                sx={{
                  gridColumn: { xs: "span 2", sm: "auto" },
                  borderRadius: 3,
                  p: 1.5,
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  position: "relative",
                  overflow: "hidden",
                  transition: "transform 0.15s ease, box-shadow 0.15s ease",
                  background: isMoreReceive
                    ? "linear-gradient(135deg, #059669 0%, #10b981 100%)"
                    : isMorePay
                    ? "linear-gradient(135deg, #c2410c 0%, #ea580c 100%)"
                    : "linear-gradient(135deg, #334155 0%, #475569 100%)",
                  boxShadow: isMoreReceive
                    ? "0 4px 14px rgba(16, 185, 129, 0.28)"
                    : isMorePay
                    ? "0 4px 14px rgba(234, 88, 12, 0.28)"
                    : "0 4px 12px rgba(51, 65, 85, 0.15)",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
                  <Box
                    sx={{
                      display: "inline-flex",
                      alignItems: "center",
                      px: 1,
                      py: 0.25,
                      borderRadius: 1.5,
                      bgcolor: "rgba(255, 255, 255, 0.22)",
                      backdropFilter: "blur(4px)",
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{
                        fontWeight: 800,
                        color: "#ffffff",
                        fontSize: "0.72rem",
                        textTransform: "uppercase",
                        letterSpacing: "0.03em",
                      }}
                    >
                      {finalTitle}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      bgcolor: "rgba(255, 255, 255, 0.25)",
                      backdropFilter: "blur(4px)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <AccountBalanceWalletIcon sx={{ fontSize: 16, color: "#ffffff" }} />
                  </Box>
                </Box>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 900,
                    color: "#ffffff",
                    fontSize: { xs: "1.2rem", sm: "1.4rem" },
                    letterSpacing: "-0.01em",
                  }}
                >
                  ₹ {formatAmount(finalAmount)}
                </Typography>
                <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.9)", fontSize: "0.7rem", mt: 0.25, fontWeight: 500 }}>
                  {finalSubtitle}
                </Typography>
              </Card>
            );
          })()}
        </Box>

        {/* 4. Filter & Search Toolbar */}
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 3,
            border: "1px solid #e2e8f0",
            bgcolor: "#ffffff",
          }}
        >
          <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
            {/* Filter Modal Button */}
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Button
                size="small"
                variant={activeFiltersCount > 0 ? "contained" : "outlined"}
                startIcon={<FilterListIcon sx={{ fontSize: 16 }} />}
                onClick={() => setIsFilterOpen(true)}
                sx={{
                  borderRadius: 2,
                  textTransform: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  height: 30,
                  px: 1.25,
                }}
              >
                Filter{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ""}
              </Button>

              {/* Desktop Bulk Actions Button (Screens >= 1024px) */}
              <Button
                size="small"
                variant="outlined"
                color="secondary"
                disabled={selectedIds.length === 0}
                onClick={(e) => setBulkAnchorEl(e.currentTarget)}
                sx={{
                  display: { xs: "none", lg: "inline-flex" },
                  borderRadius: 2,
                  textTransform: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  height: 30,
                  px: 1.25,
                }}
              >
                Bulk Actions{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
              </Button>

              {/* Bulk Actions Menu */}
              <Menu
                anchorEl={bulkAnchorEl}
                open={Boolean(bulkAnchorEl)}
                onClose={() => setBulkAnchorEl(null)}
              >
                <MenuItem
                  onClick={(e) => {
                    setBulkAnchorEl(null);
                    setStatusMenuAnchorEl(e.currentTarget);
                  }}
                >
                  Change Status
                </MenuItem>
                <Tooltip title={selectedIds.length > 1 ? "Select a single entry to edit" : ""}>
                  <span style={{ display: "block" }}>
                    <MenuItem
                      disabled={!singleEditableEntry}
                      onClick={handleBulkEdit}
                    >
                      Edit
                    </MenuItem>
                  </span>
                </Tooltip>
                <MenuItem
                  onClick={() => {
                    setBulkAnchorEl(null);
                    setConfirmBulkDeleteOpen(true);
                  }}
                  sx={{ color: "error.main" }}
                >
                  Delete Selected
                </MenuItem>
              </Menu>

              {/* Status Submenu */}
              <Menu
                anchorEl={statusMenuAnchorEl}
                open={Boolean(statusMenuAnchorEl)}
                onClose={() => setStatusMenuAnchorEl(null)}
              >
                <MenuItem onClick={() => handleBulkChangeStatus("Settled")}>
                  Set Received / Paid
                </MenuItem>
                <MenuItem onClick={() => handleBulkChangeStatus("Pending")}>
                  Set Pending
                </MenuItem>
              </Menu>
            </Box>

            {/* Search Input */}
            <TextField
              size="small"
              placeholder="Search transactions..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon sx={{ fontSize: 18, color: "text.secondary" }} />
                  </InputAdornment>
                ),
              }}
              sx={{ minWidth: { xs: "100%", sm: 220 }, "& .MuiOutlinedInput-root": { borderRadius: 2 } }}
            />
          </Box>
        </Paper>

        {/* 5. Transactions List (Mobile Card + Desktop Table) */}
        <Paper
          elevation={0}
          sx={{
            borderRadius: 3,
            border: "1px solid #e2e8f0",
            bgcolor: "#ffffff",
            overflow: "hidden",
          }}
        >
          {/* Mobile Card View (Screens < 1024px) */}
          <Box sx={{ display: { xs: "block", lg: "none" } }}>
            {/* Subheader Toolbar with Select All */}
            <Box
              sx={{
                px: { xs: 2, sm: 2.5 },
                py: 1.5,
                bgcolor: "#f8fafc",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Checkbox
                  size="small"
                  indeterminate={selectedIds.length > 0 && selectedIds.length < selectableFilteredEntries.length}
                  checked={selectableFilteredEntries.length > 0 && selectedIds.length === selectableFilteredEntries.length}
                  disabled={selectableFilteredEntries.length === 0}
                  onChange={handleSelectAll}
                  sx={{ p: 0.25 }}
                />
                <Typography variant="body2" sx={{ fontWeight: 600, color: "#475467" }}>
                  Select All ({selectedIds.length > 0 ? selectedIds.length : selectableFilteredEntries.length})
                </Typography>
              </Box>
              <Button
                size="small"
                variant="outlined"
                color="secondary"
                disabled={selectedIds.length === 0}
                onClick={(e) => setBulkAnchorEl(e.currentTarget)}
                sx={{
                  py: 0.25,
                  px: 1.25,
                  fontSize: "0.75rem",
                  height: 28,
                  borderRadius: 1.5,
                  textTransform: "none",
                  fontWeight: 600,
                }}
              >
                Bulk Actions{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
              </Button>
            </Box>

            {sortedEntries.length === 0 ? (
              <Box sx={{ p: 4, textAlign: "center" }}>
                <Typography variant="body1" sx={{ fontWeight: 600, color: "text.secondary" }}>
                  No entries found
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  Try adjusting your filters or create a new entry
                </Typography>
              </Box>
            ) : (
              <Stack spacing={1.5} sx={{ p: 1.5 }}>
                {sortedEntries.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((entry) => {
                  const isReceive = entry.directionType === "receive";
                  const isPending = entry.paymentStatus === "Pending";
                  const isSelected = selectedIds.includes(entry._id);
                  const isMyEntry = entry.isMine || entry.creatorName === "You";
                  return (
                    <Paper
                      key={entry._id}
                      elevation={0}
                      sx={{
                        p: { xs: 1.75, sm: 2 },
                        borderRadius: 2.5,
                        border: "1px solid #e2e8f0",
                        outline: isSelected ? "2px solid #1976d2" : "none",
                        outlineOffset: "-2px",
                        bgcolor: isSelected ? "rgba(25, 118, 210, 0.03)" : "#ffffff",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {/* Top row: Badges + Status */}
                      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 1, mb: 1.25 }}>
                        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.75, minWidth: 0, flex: 1 }}>
                          {renderRowCheckbox(entry, isMyEntry, isSelected, { p: 0.25 })}
                          <Chip
                            label={entry.direction}
                            size="small"
                            variant="outlined"
                            color={isReceive ? "primary" : "warning"}
                            sx={{ height: 24, fontSize: "0.74rem", fontWeight: 600 }}
                          />
                          {renderTypeChip(entry)}
                        </Box>

                        <Box sx={{ flexShrink: 0 }}>
                          {renderStatusChip(entry)}
                        </Box>
                      </Box>

                      {/* Middle row: Amount + Date & Time */}
                      <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 1, my: 1 }}>
                        <Typography
                          variant="h6"
                          sx={{
                            fontWeight: 800,
                            color: isReceive ? "#1976d2" : "#ea580c",
                            fontSize: { xs: "1.15rem", sm: "1.25rem" },
                          }}
                        >
                          ₹ {formatAmount(entry.amount)}
                        </Typography>

                        <Typography variant="caption" sx={{ color: "#64748b", fontWeight: 600, fontSize: "0.74rem" }}>
                          {formatDate(entry.date)} • {entry.time || ""}
                        </Typography>
                      </Box>

                      {/* Description Callout */}
                      {entry.description && (
                        <Box sx={{ bgcolor: "#f8fafc", p: 1, borderRadius: 1.5, borderLeft: "3px solid #1976d2", my: 1 }}>
                          <Typography variant="caption" sx={{ color: "#475569", fontStyle: "italic", fontSize: "0.78rem", display: "block", wordBreak: "break-word" }}>
                            "{entry.description}"
                          </Typography>
                        </Box>
                      )}

                      {/* Bottom row: Creator source info */}
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, pt: 1, borderTop: "1px solid #f1f5f9" }}>
                        <Typography variant="caption" sx={{ color: "#64748b" }}>
                          Source: <strong>{entry.creatorName}</strong>
                        </Typography>
                        <Chip
                          label={isMyEntry ? "You" : entry.creatorName}
                          size="small"
                          variant="outlined"
                          color={isMyEntry ? "default" : "primary"}
                          sx={{
                            height: 24,
                            fontSize: "0.74rem",
                            fontWeight: 600,
                            borderColor: isMyEntry ? "#cbd5e1" : undefined,
                            color: isMyEntry ? "#475569" : undefined,
                          }}
                        />
                      </Box>
                    </Paper>
                  );
                })}
              </Stack>
            )}
          </Box>

          {/* Desktop Table View (Screens >= 1024px) */}
          <Box sx={{ display: { xs: "none", lg: "block" } }}>
            <TableContainer
              sx={{
                width: "100%",
                overflowX: "auto",
                WebkitOverflowScrolling: "touch",
                "&::-webkit-scrollbar": { height: "6px" },
                "&::-webkit-scrollbar-track": { backgroundColor: "#f8fafc" },
                "&::-webkit-scrollbar-thumb": {
                  backgroundColor: "rgba(0, 0, 0, 0.18)",
                  borderRadius: "3px",
                  "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.3)" },
                },
              }}
            >
              <Table sx={{ minWidth: 700 }}>
                <TableHead sx={{ bgcolor: "#f8fafc" }}>
                  <TableRow>
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        indeterminate={selectedIds.length > 0 && selectedIds.length < selectableFilteredEntries.length}
                        checked={selectableFilteredEntries.length > 0 && selectedIds.length === selectableFilteredEntries.length}
                        disabled={selectableFilteredEntries.length === 0}
                        onChange={handleSelectAll}
                      />
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }} sortDirection={orderBy === "direction" ? order : false}>
                      <TableSortLabel
                        active={orderBy === "direction"}
                        direction={orderBy === "direction" ? order : "asc"}
                        onClick={() => handleRequestSort("direction")}
                      >
                        Category
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }} sortDirection={orderBy === "type" ? order : false}>
                      <TableSortLabel
                        active={orderBy === "type"}
                        direction={orderBy === "type" ? order : "asc"}
                        onClick={() => handleRequestSort("type")}
                      >
                        Type
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }} sortDirection={orderBy === "date" ? order : false}>
                      <TableSortLabel
                        active={orderBy === "date"}
                        direction={orderBy === "date" ? order : "desc"}
                        onClick={() => handleRequestSort("date")}
                      >
                        Date & Time
                      </TableSortLabel>
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }}>Creator / Source</TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }}>Description</TableCell>
                    <TableCell sx={{ fontWeight: 600, color: "#475467" }} sortDirection={orderBy === "paymentStatus" ? order : false}>
                      <TableSortLabel
                        active={orderBy === "paymentStatus"}
                        direction={orderBy === "paymentStatus" ? order : "asc"}
                        onClick={() => handleRequestSort("paymentStatus")}
                      >
                        Status
                      </TableSortLabel>
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600, color: "#475467" }} sortDirection={orderBy === "amount" ? order : false}>
                      <TableSortLabel
                        active={orderBy === "amount"}
                        direction={orderBy === "amount" ? order : "asc"}
                        onClick={() => handleRequestSort("amount")}
                      >
                        Amount
                      </TableSortLabel>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sortedEntries.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} align="center" sx={{ py: 6, color: "text.secondary" }}>
                        <Typography variant="body1" sx={{ fontWeight: 600, color: "text.secondary" }}>
                          No entries found
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                          Try adjusting your filters or create a new entry
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ) : (
                    sortedEntries.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((entry) => {
                      const isReceive = entry.directionType === "receive";
                      const isPending = entry.paymentStatus === "Pending";
                      const isMyEntry = entry.isMine || entry.creatorName === "You";
                      return (
                        <TableRow key={entry._id} hover sx={{ "&:last-child td, &:last-child th": { border: 0 } }}>
                          <TableCell padding="checkbox">
                            {renderRowCheckbox(entry, isMyEntry, selectedIds.includes(entry._id))}
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={entry.direction}
                              size="small"
                              variant="outlined"
                              color={isReceive ? "primary" : "warning"}
                              sx={{ height: 24, fontSize: "0.74rem", fontWeight: 600 }}
                            />
                          </TableCell>
                          <TableCell>
                            {renderTypeChip(entry)}
                          </TableCell>
                          <TableCell sx={{ whiteSpace: "nowrap" }}>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                              {formatDate(entry.date)}
                            </Typography>
                            <Typography variant="caption" sx={{ color: "text.secondary" }}>
                              {entry.time || ""}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: "nowrap" }}>
                            <Chip
                              label={isMyEntry ? "You" : entry.creatorName}
                              size="small"
                              variant="outlined"
                              color={isMyEntry ? "default" : "primary"}
                              sx={{
                                height: 24,
                                fontSize: "0.74rem",
                                fontWeight: 600,
                                borderColor: isMyEntry ? "#cbd5e1" : undefined,
                                color: isMyEntry ? "#475569" : undefined,
                              }}
                            />
                          </TableCell>
                          <TableCell sx={{ maxWidth: 200 }}>
                            <Typography variant="body2" color="text.secondary" noWrap>
                              {entry.description || "—"}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            {renderStatusChip(entry)}
                          </TableCell>
                          <TableCell align="right">
                            <Typography
                              variant="body1"
                              sx={{
                                fontWeight: 800,
                                color: isReceive ? "#1976d2" : "#ea580c",
                              }}
                            >
                              ₹ {formatAmount(entry.amount)}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>

          {/* Pagination Footer - Fixed to Card, Never scrolls horizontally */}
          <Divider />
          <Box sx={{ width: "100%", bgcolor: "background.paper" }}>
            <TablePagination
              rowsPerPageOptions={[5, 10, 20, 50, 100]}
              component="div"
              count={sortedEntries.length}
              rowsPerPage={rowsPerPage}
              page={page}
              onPageChange={handleChangePage}
              onRowsPerPageChange={handleChangeRowsPerPage}
              sx={{
                width: "100%",
                "& .MuiTablePagination-toolbar": {
                  flexWrap: { xs: "wrap", sm: "nowrap" },
                  justifyContent: { xs: "center", sm: "flex-end" },
                  px: { xs: 1, sm: 2 },
                  gap: { xs: 0.5, sm: 0 },
                },
                "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows": {
                  fontSize: { xs: "0.78rem", sm: "0.875rem" },
                  my: 0.5,
                },
              }}
            />
          </Box>
        </Paper>
      </Stack>

      {/* Filter Modal like all pages have */}
      <MemberDetailFilterModal
        open={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        currentFilters={filters}
        onApplyFilters={(applied) => {
          setFilters(applied);
          setPage(0);
        }}
        onResetFilters={() => {
          setFilters(defaultMemberDetailFilters);
          setPage(0);
        }}
      />

      {/* Edit Entry Modals (To Receive / To Pay) */}
      <EditEntryModal
        open={Boolean(editingEntry && editingEntry.directionType === "receive")}
        entry={editingEntry?.directionType === "receive" ? editingEntry : null}
        onClose={() => setEditingEntry(null)}
        onEntryUpdated={(msg) => {
          setSelectedIds([]);
          fetchMemberDetail(false);
          setSnackbar({ open: true, message: msg || "Entry updated successfully.", severity: "success" });
        }}
      />

      <EditToPayModal
        open={Boolean(editingEntry && editingEntry.directionType === "pay")}
        entry={editingEntry?.directionType === "pay" ? editingEntry : null}
        onClose={() => setEditingEntry(null)}
        onEntryUpdated={(msg) => {
          setSelectedIds([]);
          fetchMemberDetail(false);
          setSnackbar({ open: true, message: msg || "Entry updated successfully.", severity: "success" });
        }}
      />

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        open={confirmBulkDeleteOpen}
        onClose={() => !actionLoading && setConfirmBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title="Confirm Bulk Deletion"
        disableConfirm={validDeletableEntries.length === 0}
        message={
          validDeletableEntries.length === 0 ? (
            <Alert severity="error">
              None of the {selectedIds.length} selected entries can be deleted because they were created by another member.
            </Alert>
          ) : (
            <Typography variant="body1">
              Are you sure you want to delete <strong>{validDeletableEntries.length}</strong> selected{" "}
              {validDeletableEntries.length === 1 ? "entry" : "entries"}? This action cannot be undone.
            </Typography>
          )
        }
        loading={actionLoading}
        confirmText={`Delete (${validDeletableEntries.length})`}
      />

      {/* Feedback Snackbar */}
      <AppToast
        open={snackbar.open}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        message={snackbar.message}
        severity={snackbar.severity}
      />
    </Box>
  );
};

export default MemberDetailPage;
