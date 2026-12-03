import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Autocomplete,
  Chip,
  Box,
  Typography,
  FormHelperText,
  Alert,
  FormControlLabel,
  Checkbox,
  CircularProgress,
  Avatar,
  createFilterOptions,
  IconButton,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import DateTimeField from "../components/DateTimeField";
import { memberService, entryService } from "../services/api";
import { useProfile } from "../context/ProfileContext";
import { useAuth } from "../context/AuthContext";
import { formatAmount, capitalizeName, isCurrentLoggedInUser } from "../utils/formatters";
import { useRealtimeSync } from "../hooks/useRealtimeSync";

const filter = createFilterOptions();

const AddEntryModal = ({ open, onClose, onEntryCreated }) => {
  const { profile } = useProfile();
  const { user } = useAuth();
  const [members, setMembers] = useState([]);
  const [selectedNames, setSelectedNames] = useState([]);
  const [inputValue, setInputValue] = useState("");
  const [type, setType] = useState("Expense");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [time, setTime] = useState(new Date().toTimeString().split(" ")[0].substring(0, 5));
  const [includeMine, setIncludeMine] = useState(false);
  const [splitMode, setSplitMode] = useState("equal"); // "equal" | "separate"
  const [memberAmounts, setMemberAmounts] = useState({}); // { [key]: string }
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const memberInputRef = useRef(null);
  const amountRef = useRef(null);
  const dateRef = useRef(null);
  const timeRef = useRef(null);

  const getInitials = (name) => {
    if (!name) return "?";
    const parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  // Fetch available members for multi-select
  useEffect(() => {
    if (open) {
      memberService
        .getMembers()
        .then((res) => {
          if (res.success) {
            setMembers(res.data);
          }
        })
        .catch(console.error);

      // Reset form
      setSelectedNames([]);
      setInputValue("");
      setType("Expense");
      setAmount("");
      setDescription("");
      setDate(new Date().toISOString().split("T")[0]);
      setTime(new Date().toTimeString().split(" ")[0].substring(0, 5));
      setIncludeMine(false);
      setSplitMode("equal");
      setMemberAmounts({});
      setErrors({});
      setError("");
    }
  }, [open]);

  useRealtimeSync(
    ["members", "users"],
    () => {
      if (open) {
        memberService
          .getMembers()
          .then((res) => {
            if (res.success) {
              setMembers(res.data);
            }
          })
          .catch(console.error);
      }
    },
    { enabled: Boolean(open) }
  );

  // Dropdown options: only real members (never include logged-in user or "myself")
  const autocompleteOptions = useMemo(() => {
    return members.filter((m) => !isCurrentLoggedInUser(m, profile, user));
  }, [members, profile, user]);

  // Split is active if multiple members are selected, OR at least 1 member + myself
  const isSplitActive = selectedNames.length > 1 || (selectedNames.length >= 1 && includeMine);
  const totalSplitCount = selectedNames.length + (includeMine ? 1 : 0);
  const numericAmount = Math.trunc(parseFloat(amount) || 0);
  const splitPerPerson = isSplitActive && totalSplitCount > 0 ? Math.trunc(numericAmount / totalSplitCount) : 0;

  const participants = useMemo(() => {
    const list = selectedNames.map((item, idx) => {
      const name = typeof item === "string" ? item : (item.fullName || item.name || "");
      const id = typeof item === "string" ? null : item._id;
      const key = id ? String(id) : `name_${name.toLowerCase().trim()}_${idx}`;
      return { key, name: capitalizeName(name), memberId: id, isMine: false };
    });
    if (includeMine) {
      list.push({ key: "myself", name: "Myself (You)", memberId: null, isMine: true });
    }
    return list;
  }, [selectedNames, includeMine]);

  const handleSplitModeChange = (mode) => {
    setSplitMode(mode);
    if (mode === "separate") {
      const currentNum = Math.trunc(parseFloat(amount) || 0);
      const count = participants.length || 1;
      const defaultShare = currentNum > 0 ? String(Math.trunc(currentNum / count)) : "";
      setMemberAmounts((prev) => {
        const next = { ...prev };
        participants.forEach((p) => {
          if (!next[p.key] || next[p.key] === "0") {
            next[p.key] = defaultShare;
          }
        });
        return next;
      });
    }
  };

  const handleMemberAmountChange = (key, val) => {
    const nextAmounts = { ...memberAmounts, [key]: val };
    setMemberAmounts(nextAmounts);

    const sum = participants.reduce((acc, p) => {
      const num = Math.trunc(parseFloat(nextAmounts[p.key]) || 0);
      return acc + num;
    }, 0);

    setAmount(sum > 0 ? String(sum) : "");
    if (errors.amount) setErrors((prev) => ({ ...prev, amount: false }));
  };

  // If split is active, auto-set to Split; else default to Expense if currently Split
  useEffect(() => {
    if (isSplitActive) {
      setType("Split");
    } else if (type === "Split") {
      setType("Expense");
    }
  }, [isSplitActive, type]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    let finalNames = [...selectedNames];
    if (inputValue && inputValue.trim()) {
      const trimmed = capitalizeName(inputValue);
      const alreadyIn = finalNames.some(
        (item) => (typeof item === "string" ? item : item.fullName).toLowerCase() === trimmed.toLowerCase()
      );
      if (!alreadyIn) {
        finalNames.push(trimmed);
      }
    }

    const isSplit = finalNames.length > 1 || (finalNames.length >= 1 && includeMine);
    const newErrors = {};
    if (finalNames.length === 0) newErrors.members = true;
    if (!amount || numericAmount <= 0) newErrors.amount = true;
    if (!date || !date.trim()) newErrors.date = true;
    if (!time || !time.trim()) newErrors.time = true;

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      if (newErrors.members && memberInputRef.current) memberInputRef.current.focus();
      else if (newErrors.amount && amountRef.current) amountRef.current.focus();
      else if (newErrors.date && dateRef.current) dateRef.current.focus();
      else if (newErrors.time && timeRef.current) timeRef.current.focus();
      return;
    }

    if (isSplit && splitMode === "separate") {
      const hasInvalid = participants.some((p) => {
        const val = Math.trunc(parseFloat(memberAmounts[p.key]) || 0);
        return isNaN(val) || val <= 0;
      });
      if (hasInvalid) {
        setError("Please enter a valid amount (greater than ₹0) for all selected participants.");
        return;
      }
    }

    try {
      setSubmitting(true);
      const res = await entryService.createEntry({
        names: finalNames.map((item, idx) => {
          const name = typeof item === "string" ? capitalizeName(item) : capitalizeName(item.fullName || item.name || "");
          const memberId = typeof item === "string" ? null : item._id;
          const key = memberId ? String(memberId) : `name_${name.toLowerCase().trim()}_${idx}`;
          const customAmount = (isSplit && splitMode === "separate")
            ? Math.trunc(parseFloat(memberAmounts[key]) || 0)
            : undefined;

          return {
            name,
            memberId,
            amount: customAmount,
          };
        }),
        splitMode: isSplit ? splitMode : undefined,
        myAmount: (isSplit && includeMine && splitMode === "separate")
          ? Math.trunc(parseFloat(memberAmounts.myself) || 0)
          : undefined,
        type: isSplit ? "Split" : type,
        status: isSplit ? "Split" : type,
        amount: numericAmount,
        description,
        date,
        time,
        includeMine: Boolean(includeMine),
      });

      if (res.success) {
        window.dispatchEvent(new CustomEvent('moneyflow-entry-created'));
        onEntryCreated();
        onClose();
      } else {
        const msg = res.message || "Failed to create entry.";
        const lower = msg.toLowerCase();
        if (lower.includes("member") || lower.includes("name")) {
          setErrors((prev) => ({ ...prev, members: msg }));
        } else if (lower.includes("amount")) {
          setErrors((prev) => ({ ...prev, amount: msg }));
        } else {
          setError(msg);
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || "Failed to create entry.";
      const lower = msg.toLowerCase();
      if (lower.includes("member") || lower.includes("name")) {
        setErrors((prev) => ({ ...prev, members: msg }));
      } else if (lower.includes("amount")) {
        setErrors((prev) => ({ ...prev, amount: msg }));
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <form onSubmit={handleSubmit} noValidate style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden", flex: "1 1 auto" }}>
        <DialogTitle
          sx={{
            fontWeight: 700,
            pb: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span>Add To Receive</span>
          <IconButton
            aria-label="close"
            onClick={onClose}
            size="small"
            sx={{
              color: (theme) => theme.palette.grey[500],
              "&:hover": { color: "text.primary" },
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 2 }}>
          {error && <Alert severity="error">{error}</Alert>}

          {/* 1. Member Name (Multi-select from Members & add custom) */}
          <Autocomplete
            multiple
            freeSolo
            clearOnBlur={false}
            selectOnFocus
            options={autocompleteOptions}
            filterOptions={(options, params) => {
              const filtered = filter(options, params);
              const { inputValue: rawInput } = params;
              const trimmed = (rawInput || "").trim();
              const isExisting = options.some(
                (opt) => (typeof opt === "string" ? opt : opt.fullName || "").toLowerCase() === trimmed.toLowerCase()
              );
              if (trimmed !== "" && !isExisting) {
                filtered.push({
                  inputValue: trimmed,
                  fullName: `Add "${capitalizeName(trimmed)}"`,
                  isNewOption: true,
                });
              }
              return filtered;
            }}
            getOptionLabel={(option) => {
              if (typeof option === "string") return option;
              if (option.isNewOption) return capitalizeName(option.inputValue || "");
              return option.fullName || "";
            }}
            isOptionEqualToValue={(option, value) => {
              if (typeof value === "string") {
                const optName = typeof option === "string" ? option : option.fullName;
                return optName?.toLowerCase() === value.toLowerCase();
              }
              return option._id === value?._id;
            }}
            value={selectedNames}
            inputValue={inputValue}
            onInputChange={(event, newInputValue, reason) => {
              // Do not wipe out typed text on reset unless user actually picked or cleared
              if (reason !== "reset") {
                setInputValue(newInputValue);
              }
            }}
            onChange={(event, newValue) => {
              const processed = newValue.map((val) => {
                if (typeof val === "object" && val?.isNewOption) {
                  return capitalizeName(val.inputValue);
                }
                if (typeof val === "string") {
                  return capitalizeName(val);
                }
                return val;
              });
              setSelectedNames(processed);
              setInputValue("");
              if (errors.members) setErrors((prev) => ({ ...prev, members: false }));
            }}
            onBlur={() => {
              if (inputValue && inputValue.trim()) {
                const trimmed = capitalizeName(inputValue.trim());
                const alreadySelected = selectedNames.some(
                  (item) => (typeof item === "string" ? item : item.fullName || "").toLowerCase() === trimmed.toLowerCase()
                );
                if (!alreadySelected) {
                  setSelectedNames((prev) => [...prev, trimmed]);
                  setInputValue("");
                  if (errors.members) setErrors((prev) => ({ ...prev, members: false }));
                }
              }
            }}
            renderOption={(props, option) => {
              if (option.isNewOption) {
                return (
                  <Box
                    component="li"
                    {...props}
                    key="add-new-custom-option"
                    sx={{
                      fontWeight: 600,
                      color: "primary.main !important",
                      display: "flex",
                      alignItems: "center",
                      gap: 1.5,
                      py: "6px !important",
                      px: "14px !important",
                      minHeight: "36px !important",
                      cursor: "pointer",
                      bgcolor: "rgba(25, 118, 210, 0.04)",
                      "&:hover": { bgcolor: "rgba(25, 118, 210, 0.12)" },
                    }}
                  >
                    <Box
                      sx={{
                        width: 22,
                        height: 22,
                        borderRadius: "50%",
                        bgcolor: "primary.main",
                        color: "#ffffff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 14,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      +
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, color: "primary.main", fontSize: "0.875rem" }}>
                      Add &quot;{capitalizeName(option.inputValue)}&quot;
                    </Typography>
                  </Box>
                );
              }
              return (
                <Box
                  component="li"
                  {...props}
                  key={option._id || option.fullName}
                  sx={{
                    py: "6px !important",
                    px: "14px !important",
                    minHeight: "36px !important",
                  }}
                >
                  <Typography variant="body2" sx={{ fontWeight: 500, fontSize: "0.875rem" }}>
                    {capitalizeName(option.fullName)}
                  </Typography>
                </Box>
              );
            }}
            renderTags={(value, getTagProps) => (
              <>
                {value.map((option, index) => {
                  const label = typeof option === "string" ? capitalizeName(option) : capitalizeName(option.fullName);
                  return (
                    <Chip
                      variant="outlined"
                      color="primary"
                      size="small"
                      label={label}
                      sx={{ textTransform: "capitalize" }}
                      {...getTagProps({ index })}
                      key={index}
                    />
                  );
                })}
                {includeMine && (
                  <Chip
                    size="small"
                    label="Myself (You)"
                    onDelete={() => setIncludeMine(false)}
                    sx={{
                      bgcolor: "#ede9fe",
                      color: "#5b21b6",
                      fontWeight: 600,
                      "& .MuiChip-deleteIcon": {
                        color: "#6d28d9 !important",
                        fontSize: "18px",
                        opacity: 1,
                        "&:hover": {
                          color: "#4c1d95 !important",
                        },
                      },
                    }}
                  />
                )}
              </>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Member Name"
                required
                inputRef={memberInputRef}
                error={Boolean(errors.members)}
                placeholder={selectedNames.length > 0 ? "Add another member..." : "Choose members or type name..."}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    if (inputValue && inputValue.trim()) {
                      e.preventDefault();
                      const trimmed = capitalizeName(inputValue.trim());
                      const alreadySelected = selectedNames.some(
                        (item) => (typeof item === "string" ? item : item.fullName || "").toLowerCase() === trimmed.toLowerCase()
                      );
                      if (!alreadySelected) {
                        setSelectedNames((prev) => [...prev, trimmed]);
                        setInputValue("");
                        if (errors.members) setErrors((prev) => ({ ...prev, members: false }));
                      }
                    }
                  }
                }}
                inputProps={{
                  ...params.inputProps,
                  style: { textTransform: "capitalize" },
                }}
                helperText={
                  typeof errors.members === "string"
                    ? errors.members
                    : errors.members
                    ? "Member name is required."
                    : "Select 1 or more members. If multiple are selected, amount will be split."
                }
              />
            )}
          />

          {/* Inline Add myself checkbox when 1 member is selected */}
          {selectedNames.length === 1 && !includeMine && (
            <FormControlLabel
              control={
                <Checkbox
                  checked={false}
                  onChange={(e) => setIncludeMine(e.target.checked)}
                  size="small"
                  color="primary"
                />
              }
              label="Add myself (splits my share into For Self)"
              componentsProps={{
                typography: {
                  sx: { fontSize: "0.82rem", fontWeight: 500, color: "text.secondary" },
                },
              }}
              sx={{
                mt: -1.5,
                mb: -1,
                "& .MuiFormControlLabel-label": {
                  fontSize: "0.82rem",
                  fontWeight: 500,
                },
              }}
            />
          )}

          {/* Split notification & Add myself checkbox */}
          {isSplitActive && (
            <Box sx={{ p: 2, bgcolor: "#e3f2fd", borderRadius: 2, border: "1px solid #90caf9" }}>
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1.5 }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <CallSplitIcon color="primary" fontSize="small" />
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "primary.dark" }}>
                    {includeMine && selectedNames.length === 1
                      ? "Split with Myself"
                      : "Split Expense"}
                  </Typography>
                </Box>
                <Chip
                  label={`${totalSplitCount} participants`}
                  size="small"
                  color="primary"
                  variant="outlined"
                  sx={{ fontSize: "0.75rem", height: 22 }}
                />
              </Box>

              {/* Checkbox: Add myself */}
              <FormControlLabel
                control={
                  <Checkbox
                    checked={includeMine}
                    onChange={(e) => {
                      setIncludeMine(e.target.checked);
                      if (splitMode === "separate" && !e.target.checked) {
                        setMemberAmounts((prev) => {
                          const copy = { ...prev };
                          delete copy.myself;
                          return copy;
                        });
                      }
                    }}
                    size="small"
                    color="primary"
                  />
                }
                label="Add myself (splits my share into For Self)"
                componentsProps={{
                  typography: {
                    sx: { fontSize: "0.82rem", fontWeight: 500, color: "text.primary" },
                  },
                }}
                sx={{ mb: 1.5 }}
              />

              {/* Split Mode Selector */}
              <Box sx={{ mb: 1.5 }}>
                <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary", display: "block", mb: 0.75 }}>
                  Split Method:
                </Typography>
                <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, gap: 1 }}>
                  <Button
                    size="small"
                    variant={splitMode === "equal" ? "contained" : "outlined"}
                    onClick={() => handleSplitModeChange("equal")}
                    sx={{
                      textTransform: "none",
                      fontSize: "0.8rem",
                      borderRadius: 1.5,
                      flex: 1,
                      height: 36,
                      minHeight: 36,
                      py: 0,
                      boxSizing: "border-box",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Split Equally
                  </Button>
                  <Button
                    size="small"
                    variant={splitMode === "separate" ? "contained" : "outlined"}
                    onClick={() => handleSplitModeChange("separate")}
                    sx={{
                      textTransform: "none",
                      fontSize: "0.8rem",
                      borderRadius: 1.5,
                      flex: 1,
                      height: 36,
                      minHeight: 36,
                      py: 0,
                      boxSizing: "border-box",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Split Separately (Member-wise)
                  </Button>
                </Box>
              </Box>

              {/* Mode 1: Equal Split Summary */}
              {splitMode === "equal" && (
                <Box sx={{ p: 1.5, bgcolor: "rgba(25, 118, 210, 0.08)", borderRadius: 1.5, border: "1px dashed #90caf9" }}>
                  <Typography variant="body2" component="p" sx={{ color: "text.secondary", fontSize: "0.875rem", lineHeight: 1.5, mb: 0.5 }}>
                    Total amount is divided equally among <strong>{totalSplitCount} participants</strong>.
                  </Typography>
                  {numericAmount > 0 ? (
                    <Typography variant="body2" component="p" sx={{ fontWeight: 700, color: "primary.main", fontSize: "0.875rem", lineHeight: 1.5 }}>
                      ₹ {formatAmount(splitPerPerson)} per person
                      {includeMine ? " (your share added to For Self)" : ""}
                    </Typography>
                  ) : (
                    <Typography variant="body2" component="p" sx={{ color: "text.secondary", fontSize: "0.75rem", lineHeight: 1.5 }}>
                      Enter total amount below to calculate per-person share.
                    </Typography>
                  )}
                </Box>
              )}

              {/* Mode 2: Separate Member-wise Input */}
              {splitMode === "separate" && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  <Typography variant="caption" sx={{ fontWeight: 600, color: "text.secondary" }}>
                    Enter separate share for each selected participant:
                  </Typography>

                  <Box sx={{ display: "flex", flexDirection: "column", gap: 1, maxHeight: 220, overflowY: "auto", pr: 0.5 }}>
                    {participants.map((p) => {
                      const isMe = p.isMine;
                      return (
                        <Box
                          key={p.key}
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 1.5,
                            p: 1,
                            bgcolor: isMe ? "#fff8e1" : "background.paper",
                            borderRadius: 1.5,
                            border: isMe ? "1px solid #ffe082" : "1px solid #e0e0e0",
                          }}
                        >
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flex: 1 }}>
                            <Avatar
                              sx={{
                                width: 28,
                                height: 28,
                                fontSize: "0.75rem",
                                bgcolor: isMe ? "#f57c00" : "#1976d2",
                              }}
                            >
                              {isMe ? "ME" : getInitials(p.name)}
                            </Avatar>
                            <Typography
                              variant="body2"
                              sx={{
                                fontWeight: 600,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: isMe ? "warning.dark" : "text.primary",
                              }}
                            >
                              {p.name}
                            </Typography>
                          </Box>

                          <TextField
                            size="small"
                            type="number"
                            value={memberAmounts[p.key] ?? ""}
                            onChange={(e) => handleMemberAmountChange(p.key, e.target.value)}
                            placeholder="0"
                            InputProps={{
                              startAdornment: (
                                <Typography
                                  variant="caption"
                                  sx={{
                                    mr: 0.5,
                                    color: "text.secondary",
                                    fontWeight: 700,
                                    lineHeight: 1,
                                    display: "inline-flex",
                                    alignItems: "center",
                                  }}
                                >
                                  ₹
                                </Typography>
                              ),
                            }}
                            sx={{
                              width: 90,
                              "& .MuiInputBase-input": {
                                py: 0.75,
                                pl: "0 !important",
                                paddingLeft: "0 !important",
                                fontSize: "0.85rem",
                                fontWeight: 600,
                              },
                            }}
                            inputProps={{ min: "0", step: "any" }}
                          />
                        </Box>
                      );
                    })}
                  </Box>

                  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", pt: 1, mt: 0.5, borderTop: "1px dashed #90caf9" }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, color: "primary.dark" }}>
                      Total Split Sum:
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: "primary.main" }}>
                      ₹ {formatAmount(numericAmount)}
                    </Typography>
                  </Box>
                </Box>
              )}
            </Box>
          )}

          {/* 2. Type: Expense, Loan (Split when multiple or split with myself) */}
          <FormControl fullWidth required disabled={isSplitActive}>
            <InputLabel id="type-label" required>Type</InputLabel>
            <Select
              labelId="type-label"
              value={isSplitActive ? "Split" : type}
              label="Type"
              onChange={(e) => setType(e.target.value)}
            >
              {isSplitActive ? (
                <MenuItem value="Split">Split</MenuItem>
              ) : (
                [
                  <MenuItem key="Expense" value="Expense">Expense</MenuItem>,
                  <MenuItem key="Loan" value="Loan">Loan</MenuItem>,
                ]
              )}
            </Select>
            {isSplitActive && (
              <FormHelperText>
                Type automatically set to &quot;Split&quot; for multi-participant splits
              </FormHelperText>
            )}
          </FormControl>

          {/* 3. Amount */}
          <TextField
            label={isSplitActive && splitMode === "separate" ? "Total Amount (₹) — Auto-calculated" : "Amount (₹)"}
            type="number"
            value={amount}
            inputRef={amountRef}
            error={Boolean(errors.amount)}
            disabled={isSplitActive && splitMode === "separate"}
            helperText={
              isSplitActive && splitMode === "separate"
                ? "Calculated automatically from separate member shares above"
                : typeof errors.amount === "string"
                ? errors.amount
                : errors.amount
                ? "Please enter a valid amount."
                : ""
            }
            onChange={(e) => {
              setAmount(e.target.value);
              if (errors.amount) setErrors((prev) => ({ ...prev, amount: false }));
            }}
            placeholder="e.g. 1500"
            fullWidth
            required
            inputProps={{ min: "0", step: "any" }}
          />

          {/* Description */}
          <TextField
            label="Description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Dinner with team, office supplies, cab fare..."
            fullWidth
          />

          {/* 4. & 5. Date & Time */}
          <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, gap: 2 }}>
            <DateTimeField
              label="Date"
              type="date"
              value={date}
              inputRef={dateRef}
              error={Boolean(errors.date)}
              helperText={errors.date ? "Date is required" : ""}
              onChange={(e) => {
                setDate(e.target.value);
                if (errors.date) setErrors((prev) => ({ ...prev, date: false }));
              }}
              fullWidth
              required
            />
            <DateTimeField
              label="Time"
              type="time"
              value={time}
              inputRef={timeRef}
              error={Boolean(errors.time)}
              helperText={errors.time ? "Time is required" : ""}
              onChange={(e) => {
                setTime(e.target.value);
                if (errors.time) setErrors((prev) => ({ ...prev, time: false }));
              }}
              fullWidth
              required
            />
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting}
            startIcon={submitting && <CircularProgress size={18} />}
          >
            {submitting ? "Saving..." : "Add To Receive"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default AddEntryModal;
