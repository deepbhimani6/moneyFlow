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
  TableSortLabel,
  Divider,
  Fab,
  Stack,
  Grid,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import FilterListIcon from "@mui/icons-material/FilterList";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditIcon from "@mui/icons-material/Edit";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import { forSelfService } from "../services/api";
import AppToast from "../components/AppToast";
import { useRealtimeSync } from "../hooks/useRealtimeSync";
import AddForSelfModal from "../modals/AddForSelfModal";
import EditForSelfModal from "../modals/EditForSelfModal";
import FilterForSelfModal from "../modals/FilterForSelfModal";
import DeleteConfirmModal from "../modals/DeleteConfirmModal";
import { formatDate, formatTime, formatAmount, compareEntriesLatestFirst, toInputTimeFormat } from "../utils/formatters";

const getTypeChip = (type, isSplit) => {
  if (isSplit || type === "Split") {
    return (
      <Chip
        icon={<CallSplitIcon sx={{ "&&": { fontSize: 14 } }} />}
        label="Split"
        size="small"
        color="info"
        variant="outlined"
      />
    );
  }
  switch (type) {
    case "Add Balance":
      return <Chip label="Add Balance" size="small" color="primary" variant="outlined" />;
    case "Expense":
      return <Chip label="Expense" size="small" color="error" variant="outlined" />;
    default:
      return <Chip label={type || "Add Balance"} size="small" variant="outlined" />;
  }
};

const TABLE_RADIUS = 10;

const ForSelfPage = () => {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);

  // Confirm delete modals state
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Filters state
  const [filters, setFilters] = useState({
    status: "All",
    search: "",
    description: "",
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

  // Bulk actions menu
  const [bulkAnchorEl, setBulkAnchorEl] = useState(null);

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
      } else if (orderBy === "type") {
        // Ensure "Add Balance" sorts above "Expense" and "Split" in asc order
        const aType = (a.isSplit ? "split" : (a.type || a.status || "")).toLowerCase();
        const bType = (b.isSplit ? "split" : (b.type || b.status || "")).toLowerCase();
        if (aType === "add balance" && bType !== "add balance") return order === "asc" ? -1 : 1;
        if (bType === "add balance" && aType !== "add balance") return order === "asc" ? 1 : -1;
        aVal = aType;
        bVal = bType;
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
      const res = await forSelfService.getForSelfEntries(filters);
      if (res.success) {
        setEntries(res.data);
        const validIdSet = new Set((res.data || []).map((item) => item._id));
        setSelectedIds((prev) => prev.filter((id) => validIdSet.has(id)));
      }
    } catch (err) {
      console.error(err);
      if (!silent) {
        setSnackbar({ open: true, message: "Failed to load entries", severity: "error" });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [filters]);

  useRealtimeSync(
    ["for-self", "to-receive", "profile"],
    () => fetchEntries(true)
  );

  useEffect(() => {
    if (page > 0 && page * rowsPerPage >= sortedEntries.length) {
      setPage(Math.max(0, Math.ceil(sortedEntries.length / rowsPerPage) - 1));
    }
  }, [sortedEntries.length, page, rowsPerPage]);

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedIds(entries.map((item) => item._id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleSelectOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  // Single delete execution after confirmation
  const handleConfirmSingleDelete = async () => {
    if (!itemToDelete) return;
    try {
      setActionLoading(true);
      await forSelfService.deleteForSelfEntry(itemToDelete);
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

  // Bulk delete execution after confirmation
  const handleConfirmBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    try {
      setActionLoading(true);
      await forSelfService.bulkDelete(selectedIds);
      setSnackbar({ open: true, message: `${selectedIds.length} entries deleted.`, severity: "success" });
      setSelectedIds([]);
      setConfirmBulkDeleteOpen(false);
      fetchEntries();
    } catch (err) {
      console.error(err);
      setSnackbar({ open: true, message: "Failed bulk deletion.", severity: "error" });
    } finally {
      setActionLoading(false);
    }
  };

  const isAllSelected = entries.length > 0 && selectedIds.length === entries.length;
  const isIndeterminate = selectedIds.length > 0 && selectedIds.length < entries.length;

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
          For Self
        </Typography>

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {/* Filter Button */}
          <Button variant="outlined" startIcon={<FilterListIcon sx={{ fontSize: 16 }} />} onClick={() => setIsFilterOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Filter
          </Button>

          {/* Add For Self Button */}
          <Button variant="contained" startIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={() => setIsAddOpen(true)} size="small" sx={{ borderRadius: 2, textTransform: "none", fontWeight: 600, fontSize: "0.8rem", height: 30, px: 1.25 }}>
            Add For Self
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

          {/* Bulk Actions Menu (Only Delete Selected, Change Status removed) */}
          <Menu anchorEl={bulkAnchorEl} open={Boolean(bulkAnchorEl)} onClose={() => setBulkAnchorEl(null)}>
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
        </Box>
      </Box>

      {/* For Self Data Table Card */}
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
                onChange={handleSelectAll}
                size="small"
                sx={{ p: 0.25 }}
              />
              <Typography variant="body2" sx={{ fontWeight: 600, color: "#475467" }}>
                Select All ({selectedIds.length > 0 ? selectedIds.length : entries.length})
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
                const rowType = row.type || (["Expense", "Add Balance"].includes(row.status) ? row.status : "Expense");
                const isAddBalance = (rowType || "").toLowerCase() === "add balance";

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
                    {/* Top row: Checkbox, Type & Split badges, Amount */}
                    <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1, mb: 1 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
                        <Checkbox
                          checked={isSelected}
                          onChange={() => handleSelectOne(row._id)}
                          size="small"
                          sx={{ p: 0.25 }}
                        />
                        {getTypeChip(rowType, row.isSplit)}
                      </Box>

                      <Typography
                        variant="h6"
                        sx={{
                          fontWeight: 800,
                          color: isAddBalance ? "primary.main" : "#d32f2f",
                          fontSize: "1.1rem",
                          flexShrink: 0,
                        }}
                      >
                        ₹ {formatAmount(row.amount)}
                      </Typography>
                    </Box>

                    {/* Date & Time */}
                    <Typography variant="caption" sx={{ color: "#64748b", fontWeight: 500, fontSize: "0.74rem", display: "block", mb: 0.75 }}>
                      {formatDate(row.date)} • {formatTime(row.time)}
                    </Typography>

                    {/* Description */}
                    {row.description && (
                      <Box sx={{ bgcolor: "#f8fafc", p: 1, borderRadius: 1.5, borderLeft: `3px solid ${isAddBalance ? "#1976d2" : "#ed6c02"}`, my: 1 }}>
                        <Typography variant="caption" sx={{ color: "#475569", fontStyle: "italic", fontSize: "0.78rem", display: "block", wordBreak: "break-word" }}>
                          "{row.description}"
                        </Typography>
                      </Box>
                    )}

                    {/* Actions row */}
                    <Divider sx={{ my: 1, borderColor: "#f1f5f9" }} />
                    <Box sx={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 0.75, flexWrap: "nowrap" }}>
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
                    onChange={handleSelectAll}
                    size="small"
                  />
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

                <TableCell sx={{ fontWeight: 600 }}>Description</TableCell>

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
                  <TableCell colSpan={7} align="center" sx={{ py: 6 }}>
                    <CircularProgress size={32} />
                  </TableCell>
                </TableRow>
              ) : entries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} align="center" sx={{ py: 6, color: "text.secondary" }}>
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
                  const rowType = row.type || row.status;

                  return (
                    <TableRow
                      key={row._id}
                      hover
                      selected={isSelected}
                      sx={{
                        "&:last-child td, &:last-child th": { border: 0 },
                      }}
                    >
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={isSelected}
                          onChange={() => handleSelectOne(row._id)}
                          size="small"
                        />
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatDate(row.date)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{formatTime(row.time)}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{getTypeChip(rowType, row.isSplit)}</TableCell>
                      <TableCell sx={{ maxWidth: 360, minWidth: 160 }}>
                        <Typography variant="body2" sx={{ wordBreak: "break-word" }}>
                          {row.description || "-"}
                        </Typography>
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          color: (rowType || "").toLowerCase() === "add balance" ? "primary.main" : "text.primary",
                        }}
                      >
                        ₹ {formatAmount(row.amount)}
                      </TableCell>
                      <TableCell align="center" sx={{ whiteSpace: "nowrap" }}>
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
        aria-label="Add for self"
        onClick={() => setIsAddOpen(true)}
        sx={{
          position: "fixed",
          bottom: { xs: 76, lg: 32 },
          right: 20,
          zIndex: 1100,
          display: { xs: "flex", lg: "none" },
          bgcolor: "#2e7d32",
          "&:hover": { bgcolor: "#1b5e20" },
          boxShadow: "0 6px 16px rgba(46, 125, 50, 0.4)",
        }}
      >
        <AddIcon />
      </Fab>

      {/* Modals */}
      <AddForSelfModal
        open={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onEntryCreated={() => {
          fetchEntries();
          setSnackbar({ open: true, message: "Entry created successfully.", severity: "success" });
        }}
      />

      <EditForSelfModal
        open={Boolean(editingEntry)}
        entry={editingEntry}
        onClose={() => setEditingEntry(null)}
        onEntryUpdated={(msg) => {
          fetchEntries();
          setSnackbar({ open: true, message: msg || "Entry updated successfully.", severity: "success" });
        }}
      />

      <FilterForSelfModal
        open={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        currentFilters={filters}
        onApplyFilters={(applied) => setFilters(applied)}
        onResetFilters={() =>
          setFilters({
            status: "All",
            search: "",
            description: "",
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
        message={`Are you sure you want to delete ${selectedIds.length} selected entries? This action cannot be undone.`}
        loading={actionLoading}
        confirmText={`Delete (${selectedIds.length})`}
      />

      {/* Snackbar feedback */}
      <AppToast
        open={snackbar.open}
        onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
        message={snackbar.message}
        severity={snackbar.severity}
      />
    </Box>
  );
};

export default ForSelfPage;
