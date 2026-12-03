import React, { useState, useEffect, useMemo } from "react";
import {
  Box,
  Typography,
  Button,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  Paper,
  Checkbox,
  Chip,
  Menu,
  MenuItem,
  IconButton,
  CircularProgress,
  TablePagination,
  Tooltip,
  Alert,
  TableSortLabel,
  Divider,
  Fab,
  Stack,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import FilterListIcon from "@mui/icons-material/FilterList";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditIcon from "@mui/icons-material/Edit";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import { toPayService } from "../services/api";
import AppToast from "../components/AppToast";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import AddToPayModal from "../modals/AddToPayModal";
import EditToPayModal from "../modals/EditToPayModal";
import FilterToPayModal from "../modals/FilterToPayModal";
import DeleteConfirmModal from "../modals/DeleteConfirmModal";
import { formatDate, formatTime, formatAmount, capitalizeName, compareEntriesLatestFirst, toInputTimeFormat } from "../utils/formatters";

const getTypeChip = (type) => {
  switch (type) {
    case "Expense":
      return <Chip label="Expense" size="small" color="error" variant="outlined" />;
    case "Loan":
      return <Chip label="Loan" size="small" color="warning" variant="outlined" />;
    case "Installment":
      return <Chip label="Installment" size="small" color="secondary" variant="outlined" />;
    case "Split":
      return <Chip icon={<CallSplitIcon sx={{ "&&": { fontSize: 16 } }} />} label="Split" size="small" color="info" variant="outlined" />;
    default:
      return <Chip label={type || "Expense"} size="small" variant="outlined" />;
  }
};

const getStatusChip = (status, onToggle, disabled = false) => {
  const isPaid = status === "Paid";
  return (
    <Chip
      label={isPaid ? "Paid" : "Pending"}
      size="small"
      color={isPaid ? "success" : "warning"}
      variant="outlined"
      clickable={!disabled}
      onClick={disabled ? undefined : onToggle}
      sx={{
        cursor: disabled ? "not-allowed" : "pointer",
        fontWeight: 600,
        opacity: disabled ? 0.8 : 1,
      }}
    />
  );
};

const TABLE_RADIUS = 10;

const ToPayPage = () => {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);

  // Confirm modals state
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [confirmBulkStatus, setConfirmBulkStatus] = useState({ open: false, newStatus: "" });
  const [itemToDelete, setItemToDelete] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Filters state
  const [filters, setFilters] = useState({
    status: "All",
    paymentStatus: "All",
    search: "",
    description: "",
    selectedMember: null,
    forFromName: "",
    startDate: "",
    endDate: "",
    minAmount: "",
    maxAmount: "",
  });

  // Table Sorting state
  const [order, setOrder] = useState("desc");
  const [orderBy, setOrderBy] = useState("date");

  // Pagination state
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Bulk actions menus
  const [bulkAnchorEl, setBulkAnchorEl] = useState(null);
  const [statusMenuAnchorEl, setStatusMenuAnchorEl] = useState(null);

  // Request sort handler
  const handleRequestSort = (property) => {
    const isAsc = orderBy === property && order === "asc";
    setOrder(isAsc ? "desc" : "asc");
    setOrderBy(property);
  };

  // Sort entries comparator
  const sortedEntries = useMemo(() => {
    return [...entries].sort((a, b) => {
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
      } else if (orderBy === "forFromName" || orderBy === "fromName" || orderBy === "toPay") {
        aVal = (a.toPay || a.fromName || a.forFromName || "").toLowerCase();
        bVal = (b.toPay || b.fromName || b.forFromName || "").toLowerCase();
      } else if (orderBy === "type") {
        aVal = (a.type || a.status || "").toLowerCase();
        bVal = (b.type || b.status || "").toLowerCase();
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
  }, [entries, order, orderBy]);

  // Notification
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });



  const fetchEntries = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await toPayService.getToPayEntries(filters);
      if (res.success) {
        setEntries(res.data);
        const validIdSet = new Set((res.data || []).map((item) => item._id));
        setSelectedIds((prev) => prev.filter((id) => validIdSet.has(id)));
      }
    } catch (err) {
      console.error(err);
      if (!silent) {
        setSnackbar({ open: true, message: "Failed to load To Pay entries", severity: "error" });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [filters]);

  useRealtimeSync(
    ["to-pay", "members", "users", "profile"],
    () => fetchEntries(true)
  );

  useEffect(() => {
    if (page > 0 && page * rowsPerPage >= sortedEntries.length) {
      setPage(Math.max(0, Math.ceil(sortedEntries.length / rowsPerPage) - 1));
    }
  }, [sortedEntries.length, page, rowsPerPage]);

  const selectableEntries = useMemo(
    () => entries.filter((item) => item.canEdit !== false),
    [entries]
  );

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(selectableEntries.map((item) => item._id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id) => {
    const target = entries.find((item) => item._id === id);
    if (target && target.canEdit === false) {
      return;
    }
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleConfirmSingleDelete = async () => {
    if (!itemToDelete) return;
    try {
      setActionLoading(true);
      await toPayService.deleteToPayEntry(itemToDelete);
      setSelectedIds((prev) => prev.filter((item) => item !== itemToDelete));
      setSnackbar({ open: true, message: "Entry deleted successfully.", severity: "success" });
      setItemToDelete(null);
      fetchEntries();
    } catch (err) {
      console.error(err);
      setSnackbar({ open: true, message: "Failed to delete entry.", severity: "error" });
    } finally {
      setActionLoading(false);
    }
  };

  const selectedEntries = useMemo(
    () => entries.filter((e) => selectedIds.includes(e._id)),
    [entries, selectedIds]
  );
  const validDeletableEntries = useMemo(
    () => selectedEntries.filter((e) => e.canDelete !== false),
    [selectedEntries]
  );
  const invalidDeletableEntries = useMemo(
    () => selectedEntries.filter((e) => e.canDelete === false),
    [selectedEntries]
  );
  const validEditableEntries = useMemo(
    () => selectedEntries.filter((e) => e.canEdit !== false),
    [selectedEntries]
  );
  const invalidEditableEntries = useMemo(
    () => selectedEntries.filter((e) => e.canEdit === false),
    [selectedEntries]
  );
  const validStatusChangeEntries = useMemo(
    () => selectedEntries.filter((e) => e.canEdit !== false && !e.isAutoSettled),
    [selectedEntries]
  );

  const handleConfirmBulkDelete = async () => {
    if (validDeletableEntries.length === 0) return;
    try {
      setActionLoading(true);
      const res = await toPayService.bulkDelete(validDeletableEntries.map((e) => e._id));
      const deletedCount = res.deletedCount || validDeletableEntries.length;
      const skippedCount = invalidDeletableEntries.length;
      if (skippedCount > 0) {
        setSnackbar({
          open: true,
          message: `${deletedCount} entries deleted successfully. ${skippedCount} entries were skipped (only creator can delete).`,
          severity: "info",
        });
      } else {
        setSnackbar({
          open: true,
          message: `${deletedCount} entries deleted successfully.`,
          severity: "success",
        });
      }
      setSelectedIds([]);
      setConfirmBulkDeleteOpen(false);
      fetchEntries();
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

  const handleConfirmBulkStatusChange = async () => {
    const newStatus = confirmBulkStatus.newStatus;
    if (validStatusChangeEntries.length === 0 || !newStatus) {
      if (selectedEntries.some((e) => e.isAutoSettled)) {
        setSnackbar({
          open: true,
          message: "Status cannot be changed for auto-settled entries.",
          severity: "warning",
        });
      }
      return;
    }
    try {
      setActionLoading(true);
      const res = await toPayService.bulkUpdateStatus(
        validStatusChangeEntries.map((e) => e._id),
        newStatus
      );
      const updatedCount = res.updatedCount || validStatusChangeEntries.length;
      const skippedCount = selectedEntries.length - updatedCount;
      if (skippedCount > 0) {
        setSnackbar({
          open: true,
          message: `Updated status for ${updatedCount} entries to ${newStatus}. ${skippedCount} entries were skipped.`,
          severity: "info",
        });
      } else {
        setSnackbar({
          open: true,
          message: `Updated status for ${updatedCount} entries to ${newStatus}.`,
          severity: "success",
        });
      }
      setSelectedIds([]);
      setConfirmBulkStatus({ open: false, newStatus: "" });
      fetchEntries();
    } catch (err) {
      console.error(err);
      setSnackbar({
        open: true,
        message: err.response?.data?.message || "Failed bulk status update.",
        severity: "error",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleStatus = async (row) => {
    if ((row.type || row.status) === "Installment") {
      setSnackbar({
        open: true,
        message: "Installment entries are always Paid.",
        severity: "info",
      });
      return;
    }
    if (row.isAutoSettled) {
      setSnackbar({
        open: true,
        message: "Status cannot be changed for auto-settled entries.",
        severity: "warning",
      });
      return;
    }
    if (row.canEdit === false) {
      setSnackbar({
        open: true,
        message: "Only the creator of this entry can change the status.",
        severity: "warning",
      });
      return;
    }
    const current = row.paymentStatus === "Paid" ? "Paid" : "Pending";
    const nextStatus = current === "Paid" ? "Pending" : "Paid";
    try {
      await toPayService.updateToPayEntry(row._id, { paymentStatus: nextStatus });
      setEntries((prev) =>
        prev.map((item) => (item._id === row._id ? { ...item, paymentStatus: nextStatus } : item))
      );
      setSnackbar({ open: true, message: `Status updated to ${nextStatus}.`, severity: "success" });
    } catch (err) {
      console.error(err);
      setSnackbar({ open: true, message: "Failed to update status.", severity: "error" });
    }
  };

  const isAllSelected = selectableEntries.length > 0 && selectedIds.length === selectableEntries.length;
  const isIndeterminate = selectedIds.length > 0 && selectedIds.length < selectableEntries.length;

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

  const renderRowCheckbox = (row, isSelected, checkboxSx) => {
    const isOtherCreator = row.canEdit === false;
    return (
      <Tooltip title={isOtherCreator ? "Cannot select entries created by another member" : ""}>
        <span style={{ display: "inline-flex", cursor: isOtherCreator ? "not-allowed" : "default" }}>
          <Checkbox
            size="small"
            disabled={isOtherCreator}
            checked={isSelected}
            onChange={() => handleSelectOne(row._id)}
            {...(isOtherCreator ? { icon: disabledCheckboxIcon } : {})}
            sx={checkboxSx}
          />
        </span>
      </Tooltip>
    );
  };

  return (
    <Box sx={{ p: { xs: 1.5, sm: 2.5, md: 3 }, maxWidth: 1200, mx: 'auto', width: '100%', boxSizing: 'border-box' }}>
      {/* Top Header & Actions */}
      <Box
        sx={{
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          justifyContent: "space-between",
          alignItems: { xs: "flex-start", sm: "center" },
          gap: { xs: 1.5, sm: 2 },
          mb: { xs: 2, sm: 3 },
        }}
      >
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          To Pay
        </Typography>

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {/* Filter Button */}
          <Button variant="outlined" startIcon={<FilterListIcon sx={{ fontSize: 16 }} />} onClick={() => setIsFilterOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Filter
          </Button>

          {/* Add To Pay Button */}
          <Button variant="contained" startIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={() => setIsAddOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Add To Pay
          </Button>

          {/* Desktop Bulk Actions Button (Screens >= 1024px) */}
          <Button
            variant="outlined"
            color="secondary"
            size="small"
            disabled={selectedIds.length === 0}
            onClick={(e) => setBulkAnchorEl(e.currentTarget)}
            sx={{
              display: { xs: "none", lg: "inline-flex" },
              borderRadius: 2,
              fontWeight: 600,
              textTransform: "none",
              fontSize: "0.8rem",
              height: 30,
              px: 1.25,
            }}
          >
            Bulk Actions{selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}
          </Button>

          {/* Bulk Actions Menu */}
          <Menu anchorEl={bulkAnchorEl} open={Boolean(bulkAnchorEl)} onClose={() => setBulkAnchorEl(null)}>
            <MenuItem onClick={(e) => setStatusMenuAnchorEl(e.currentTarget)}>Change Status</MenuItem>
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

          {/* Submenu for Status */}
          <Menu anchorEl={statusMenuAnchorEl} open={Boolean(statusMenuAnchorEl)} onClose={() => setStatusMenuAnchorEl(null)}>
            <MenuItem
              onClick={() => {
                setStatusMenuAnchorEl(null);
                setBulkAnchorEl(null);
                setConfirmBulkStatus({ open: true, newStatus: "Paid" });
              }}
            >
              Set Paid
            </MenuItem>
            <MenuItem
              onClick={() => {
                setStatusMenuAnchorEl(null);
                setBulkAnchorEl(null);
                setConfirmBulkStatus({ open: true, newStatus: "Pending" });
              }}
            >
              Set Pending
            </MenuItem>
          </Menu>
        </Box>
      </Box>

      {/* To Pay Data Table Card */}
      <Paper
        elevation={0}
        sx={{
          borderRadius: `${TABLE_RADIUS}px`,
          border: "1px solid #e2e8f0",
          boxShadow: "none",
          overflow: "hidden",
          width: "100%",
          maxWidth: "100%",
          bgcolor: "background.paper",
        }}
      >
        {/* Mobile-First Card View (Screens < 1024px) */}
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
                indeterminate={isIndeterminate}
                checked={isAllSelected}
                disabled={selectableEntries.length === 0}
                onChange={handleSelectAll}
                size="small"
                sx={{ p: 0.25 }}
              />
              <Typography variant="body2" sx={{ fontWeight: 600, color: "#475467" }}>
                Select All ({selectedIds.length > 0 ? selectedIds.length : selectableEntries.length})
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

          {loading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
              <CircularProgress size={32} />
            </Box>
          ) : entries.length === 0 ? (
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
              {sortedEntries.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((row) => {
                const isSelected = selectedIds.includes(row._id);
                const rowType = row.type || (["Expense", "Loan"].includes(row.status) ? row.status : "Expense");
                return (
                  <Paper
                    key={row._id}
                    elevation={0}
                    sx={{
                      p: 2,
                      borderRadius: 3,
                      border: "1px solid #e2e8f0",
                      outline: isSelected ? "2px solid #1976d2" : "none",
                      outlineOffset: "-2px",
                      bgcolor: isSelected ? "rgba(25, 118, 210, 0.03)" : "#ffffff",
                      transition: "all 0.15s ease",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.03)",
                    }}
                  >
                    {/* Top row: Checkbox, Name, Split tag, Amount */}
                    <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1, mb: 1 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                        {renderRowCheckbox(row, isSelected, { p: 0.25 })}
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="subtitle1" sx={{ fontWeight: 700, fontSize: "0.95rem", lineHeight: 1.3, color: "#1e293b" }} noWrap>
                            {capitalizeName(row.toPay || row.fromName || row.forFromName)}
                          </Typography>
                        </Box>
                      </Box>

                      <Typography variant="h6" sx={{ fontWeight: 800, color: "#d32f2f", fontSize: "1.1rem", flexShrink: 0 }}>
                        ₹ {formatAmount(row.amount)}
                      </Typography>
                    </Box>

                    {/* Middle row: Type & Status chips */}
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 1, my: 1 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                        {getTypeChip(rowType)}
                        {row.canEdit === false ? (
                          <Tooltip title="Only the creator of this entry can change the status">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : row.isAutoSettled ? (
                          <Tooltip title="Status cannot be changed for auto-settled entries">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : rowType === "Installment" ? (
                          <Tooltip title="Installment entries are always Paid">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : (
                          getStatusChip(row.paymentStatus, () => handleToggleStatus(row), false)
                        )}
                      </Box>

                      <Typography variant="caption" sx={{ color: "#64748b", fontWeight: 500, fontSize: "0.74rem" }}>
                        {formatDate(row.date)} • {formatTime(row.time)}
                      </Typography>
                    </Box>

                    {/* Description/Reason row if available */}
                    {row.description && (
                      <Box sx={{ bgcolor: "#f8fafc", p: 1, borderRadius: 1.5, borderLeft: "3px solid #ed6c02", my: 1 }}>
                        <Typography variant="caption" sx={{ color: "#475569", fontStyle: "italic", fontSize: "0.78rem", display: "block", wordBreak: "break-word" }}>
                          "{row.description}"
                        </Typography>
                      </Box>
                    )}

                    {/* Actions row */}
                    <Divider sx={{ my: 1, borderColor: "#f1f5f9" }} />
                    <Box sx={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 0.75, flexWrap: "nowrap" }}>
                      {row.canEdit === false ? (
                        <>
                          <Tooltip title="Only the creator of this entry can edit it">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              <IconButton size="small" disabled sx={{ color: "action.disabled", p: 0.75 }}>
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                          <Tooltip title="Only the creator of this entry can delete it">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              <IconButton size="small" disabled sx={{ color: "action.disabled", p: 0.75 }}>
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </>
                      ) : (
                        <>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<EditIcon sx={{ fontSize: 13 }} />}
                            onClick={() => setEditingEntry(row)}
                            sx={{
                              textTransform: "none",
                              fontSize: "0.72rem",
                              py: 0.2,
                              px: 0.9,
                              height: 26,
                              minHeight: 26,
                              borderRadius: 1.5,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            startIcon={<DeleteOutlineIcon sx={{ fontSize: 13 }} />}
                            onClick={() => setItemToDelete(row._id)}
                            sx={{
                              textTransform: "none",
                              fontSize: "0.72rem",
                              py: 0.2,
                              px: 0.9,
                              height: 26,
                              minHeight: 26,
                              borderRadius: 1.5,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Delete
                          </Button>
                        </>
                      )}
                    </Box>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </Box>


        {/* Desktop Data Table (Screens >= 1024px) */}
        <TableContainer
          sx={{
            display: { xs: "none", lg: "block" },
            width: "100%",
            overflowX: "auto",
            WebkitOverflowScrolling: "touch",
            "&::-webkit-scrollbar": {
              height: "6px",
            },
            "&::-webkit-scrollbar-track": {
              backgroundColor: "#f8fafc",
            },
            "&::-webkit-scrollbar-thumb": {
              backgroundColor: "rgba(0, 0, 0, 0.18)",
              borderRadius: "3px",
              "&:hover": {
                backgroundColor: "rgba(0, 0, 0, 0.3)",
              },
            },
          }}
        >
          <Table sx={{ minWidth: 720 }}>
            <TableHead
              sx={{
                bgcolor: "#f8fafc",
                "& th": {
                  bgcolor: "#f8fafc",
                  borderBottom: "1px solid #e2e8f0",
                  py: 1.5,
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  color: "#475467",
                  whiteSpace: "nowrap",
                },
              }}
            >
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    indeterminate={isIndeterminate}
                    checked={isAllSelected}
                    disabled={selectableEntries.length === 0}
                    onChange={handleSelectAll}
                    size="small"
                  />
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} sortDirection={orderBy === "forFromName" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "forFromName"}
                    direction={orderBy === "forFromName" ? order : "asc"}
                    onClick={() => handleRequestSort("forFromName")}
                    sx={{ fontWeight: 600 }}
                  >
                    Member
                  </TableSortLabel>
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} sortDirection={orderBy === "date" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "date"}
                    direction={orderBy === "date" ? order : "asc"}
                    onClick={() => handleRequestSort("date")}
                    sx={{ fontWeight: 600 }}
                  >
                    Date
                  </TableSortLabel>
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} sortDirection={orderBy === "time" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "time"}
                    direction={orderBy === "time" ? order : "asc"}
                    onClick={() => handleRequestSort("time")}
                    sx={{ fontWeight: 600 }}
                  >
                    Time
                  </TableSortLabel>
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} sortDirection={orderBy === "type" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "type"}
                    direction={orderBy === "type" ? order : "asc"}
                    onClick={() => handleRequestSort("type")}
                    sx={{ fontWeight: 600 }}
                  >
                    Type
                  </TableSortLabel>
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} sortDirection={orderBy === "paymentStatus" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "paymentStatus"}
                    direction={orderBy === "paymentStatus" ? order : "asc"}
                    onClick={() => handleRequestSort("paymentStatus")}
                    sx={{ fontWeight: 600 }}
                  >
                    Status
                  </TableSortLabel>
                </TableCell>

                <TableCell sx={{ fontWeight: 600 }} align="right" sortDirection={orderBy === "amount" ? order : false}>
                  <TableSortLabel
                    active={orderBy === "amount"}
                    direction={orderBy === "amount" ? order : "asc"}
                    onClick={() => handleRequestSort("amount")}
                    sx={{ fontWeight: 600 }}
                  >
                    Amount
                  </TableSortLabel>
                </TableCell>

                <TableCell align="center" sx={{ fontWeight: 600 }}>
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} align="center" sx={{ py: 6 }}>
                    <CircularProgress size={32} />
                  </TableCell>
                </TableRow>
              ) : entries.length === 0 ? (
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
                sortedEntries.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage).map((row) => {
                  const isSelected = selectedIds.includes(row._id);
                  const rowType = row.type || (["Expense", "Loan"].includes(row.status) ? row.status : "Expense");

                  return (
                    <TableRow key={row._id} hover selected={isSelected} sx={{ "&:last-child td, &:last-child th": { border: 0 } }}>
                      <TableCell padding="checkbox">
                        {renderRowCheckbox(row, isSelected)}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 500, textTransform: "capitalize" }}>
                        <Box sx={{ display: "flex", alignItems: "center" }}>
                          {capitalizeName(row.toPay || row.fromName || row.forFromName)}
                        </Box>
                        {row.description && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25, fontStyle: "italic" }}>
                            {row.description}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatDate(row.date)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatTime(row.time)}</TableCell>
                      <TableCell>{getTypeChip(rowType)}</TableCell>
                      <TableCell>
                        {row.canEdit === false ? (
                          <Tooltip title="Only the creator of this entry can change the status">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : row.isAutoSettled ? (
                          <Tooltip title="Status cannot be changed for auto-settled entries">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : rowType === "Installment" ? (
                          <Tooltip title="Installment entries are always Paid">
                            <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                              {getStatusChip(row.paymentStatus, undefined, true)}
                            </span>
                          </Tooltip>
                        ) : (
                          getStatusChip(row.paymentStatus, () => handleToggleStatus(row), false)
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700 }}>
                        ₹ {formatAmount(row.amount)}
                      </TableCell>
                      <TableCell align="center">
                        {row.canEdit === false ? (
                          <Box sx={{ display: "flex", justifyContent: "center", gap: 0.5 }}>
                            <Tooltip title="Only the creator of this entry can edit it">
                              <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                                <IconButton size="small" disabled sx={{ color: "action.disabled" }}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            <Tooltip title="Only the creator of this entry can delete it">
                              <span style={{ display: "inline-block", cursor: "not-allowed" }}>
                                <IconButton size="small" disabled sx={{ color: "action.disabled" }}>
                                  <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </Box>
                        ) : (
                          <Box sx={{ display: "flex", justifyContent: "center", gap: 0.5 }}>
                            <Tooltip title={row.isSplit ? "Edit split group entry" : "Edit entry"}>
                              <IconButton size="small" color="primary" onClick={() => setEditingEntry(row)}>
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Delete entry">
                              <IconButton size="small" color="error" onClick={() => setItemToDelete(row._id)}>
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>

        {/* Pagination Footer - Fixed to Card, Never scrolls horizontally */}
        <Divider />
        <Box sx={{ width: "100%", bgcolor: "background.paper" }}>
          <TablePagination
            rowsPerPageOptions={[5, 10, 20, 50, 100]}
            component="div"
            count={entries.length}
            rowsPerPage={rowsPerPage}
            page={page}
            onPageChange={(e, newPage) => setPage(newPage)}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            sx={{
              width: "100%",
              "& .MuiTablePagination-toolbar": {
                flexWrap: { xs: "wrap", sm: "nowrap" },
                justifyContent: { xs: "center", sm: "flex-end" },
                px: { xs: 1, sm: 2 },
                gap: { xs: 0.5, sm: 0 },
              },
            }}
          />
        </Box>
      </Paper>

      {/* Mobile Floating Action Button */}
      <Fab
        color="primary"
        aria-label="Add to pay"
        onClick={() => setIsAddOpen(true)}
        sx={{
          position: "fixed",
          bottom: { xs: 76, lg: 32 },
          right: 20,
          zIndex: 1100,
          display: { xs: "flex", lg: "none" },
          bgcolor: "#ed6c02",
          "&:hover": { bgcolor: "#e65100" },
          boxShadow: "0 6px 16px rgba(237, 108, 2, 0.4)",
        }}
      >
        <AddIcon />
      </Fab>

      {/* Modals */}
      <AddToPayModal
        open={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onEntryCreated={() => {
          fetchEntries();
          setSnackbar({ open: true, message: "Entry created successfully.", severity: "success" });
        }}
      />

      <EditToPayModal
        open={Boolean(editingEntry)}
        entry={editingEntry}
        onClose={() => setEditingEntry(null)}
        onEntryUpdated={(msg) => {
          fetchEntries();
          setSnackbar({ open: true, message: msg || "Entry updated successfully.", severity: "success" });
        }}
      />

      <FilterToPayModal
        open={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        currentFilters={filters}
        onApplyFilters={(applied) => setFilters(applied)}
        onResetFilters={() =>
          setFilters({
            status: "All",
            paymentStatus: "All",
            search: "",
            description: "",
            selectedMember: null,
            forFromName: "",
            startDate: "",
            endDate: "",
            minAmount: "",
            maxAmount: "",
          })
        }
      />

      {/* Single Delete Confirmation Modal */}
      <DeleteConfirmModal
        open={Boolean(itemToDelete)}
        onClose={() => setItemToDelete(null)}
        onConfirm={handleConfirmSingleDelete}
        title="Confirm Deletion"
        message="Are you sure you want to delete this entry? This action cannot be undone."
        loading={actionLoading}
      />

      {/* Bulk Delete Confirmation Modal */}
      <DeleteConfirmModal
        open={confirmBulkDeleteOpen}
        onClose={() => setConfirmBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title="Confirm Bulk Deletion"
        disableConfirm={validDeletableEntries.length === 0}
        message={
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            {validDeletableEntries.length === 0 ? (
              <Alert severity="error">
                None of the {selectedIds.length} selected entries can be deleted because they were created by another member. Only the creator can delete their entries.
              </Alert>
            ) : invalidDeletableEntries.length > 0 ? (
              <>
                <Typography variant="body1">
                  Are you sure you want to delete <strong>{validDeletableEntries.length}</strong> selected entry/entries? This action cannot be undone.
                </Typography>
                <Alert severity="warning">
                  <strong>{invalidDeletableEntries.length}</strong> entry/entries were created by other members and cannot be deleted by you. They will be skipped.
                </Alert>
              </>
            ) : (
              <Typography variant="body1">
                Are you sure you want to delete all <strong>{selectedIds.length}</strong> selected entries? This action cannot be undone.
              </Typography>
            )}
          </Box>
        }
        loading={actionLoading}
        confirmText={
          validDeletableEntries.length === 0
            ? "Cannot Delete"
            : invalidDeletableEntries.length > 0
            ? `Delete Valid (${validDeletableEntries.length})`
            : `Delete (${selectedIds.length})`
        }
      />

      {/* Bulk Status Change Confirmation Modal */}
      <DeleteConfirmModal
        open={confirmBulkStatus.open}
        onClose={() => setConfirmBulkStatus({ open: false, newStatus: "" })}
        onConfirm={handleConfirmBulkStatusChange}
        title="Confirm Status Change"
        disableConfirm={validEditableEntries.length === 0}
        confirmColor="primary"
        message={
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            {validEditableEntries.length === 0 ? (
              <Alert severity="error">
                None of the {selectedIds.length} selected entries can be updated because they were created by another member. Only the creator can change payment status.
              </Alert>
            ) : invalidEditableEntries.length > 0 ? (
              <>
                <Typography variant="body1">
                  Are you sure you want to set status to "<strong>{confirmBulkStatus.newStatus}</strong>" for <strong>{validEditableEntries.length}</strong> entry/entries?
                </Typography>
                <Alert severity="warning">
                  <strong>{invalidEditableEntries.length}</strong> entry/entries were created by other members and cannot be updated by you. They will be skipped.
                </Alert>
              </>
            ) : (
              <Typography variant="body1">
                Are you sure you want to set status to "<strong>{confirmBulkStatus.newStatus}</strong>" for all <strong>{selectedIds.length}</strong> selected entries?
              </Typography>
            )}
          </Box>
        }
        loading={actionLoading}
        confirmText={
          validEditableEntries.length === 0
            ? "Cannot Update"
            : invalidEditableEntries.length > 0
            ? `Update Valid (${validEditableEntries.length})`
            : "Update Status"
        }
      />

      <AppToast
        open={snackbar.open}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        message={snackbar.message}
        severity={snackbar.severity}
      />
    </Box>
  );
};

export default ToPayPage;
